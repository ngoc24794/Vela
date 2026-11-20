using System.Net;
using System.Net.Sockets;
using System.Text;
using Microsoft.Extensions.Logging.Abstractions;
using Vela.Server.Auth;
using Vela.Server.Kubernetes;

namespace Vela.Server.Tests;

public sealed class ImpersonationHandlerTests
{
    [Fact]
    public async Task Handler_Injects_ImpersonateUser_And_ImpersonateGroups()
    {
        var user = new VelaUserContext(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "alice",
            "Alice",
            "vela-user",
            false,
            "csrf",
            ["devs", "team-alpha"]);

        var capture = new CapturingInnerHandler();
        var handler = new ImpersonatingDelegatingHandler(user.ImpersonatedUser, user.EffectiveImpersonateGroups)
        {
            InnerHandler = capture
        };

        using var client = new HttpClient(handler);
        await client.GetAsync("https://kubernetes.default.svc/api/v1/pods");

        Assert.NotNull(capture.LastRequest);
        Assert.Equal(["vela:alice"], capture.LastRequest!.Headers.GetValues("Impersonate-User").ToArray());
        Assert.Equal(["vela:users", "devs", "team-alpha"], capture.LastRequest.Headers.GetValues("Impersonate-Group").ToArray());
    }

    [Fact]
    public async Task Rest_Watch_And_Exec_Write_Separate_ImpersonateGroup_Header_Lines_On_Wire()
    {
        var user = new VelaUserContext(
            Guid.NewGuid(),
            Guid.NewGuid(),
            "qa",
            "QA",
            "vela-user",
            false,
            "csrf",
            ["vela:admins"]);

        // 1. REST path via KubernetesClientFactory.CreateForUser
        var restBody = "{\"kind\":\"NodeList\",\"items\":[]}";
        var restRaw = await CaptureRawWireHeadersAsync(async kubeconfig =>
        {
            var factory = new KubernetesClientFactory(NullLogger<KubernetesClientFactory>.Instance, kubeconfig);
            using var client = factory.CreateForUser(user);
            await client.CoreV1.ListNodeWithHttpMessagesAsync();
        }, $"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {restBody.Length}\r\n\r\n{restBody}");

        AssertSeparateGroupLines(restRaw, "vela:qa", ["vela:users", "vela:admins"]);

        // 2. Watch path via KubernetesClientFactory.OpenWatchStreamAsync
        var watchRaw = await CaptureRawWireHeadersAsync(async kubeconfig =>
        {
            var factory = new KubernetesClientFactory(NullLogger<KubernetesClientFactory>.Instance, kubeconfig);
            using var resp = await factory.OpenWatchStreamAsync(user, "/api/v1/nodes?watch=true", CancellationToken.None);
        }, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 0\r\n\r\n");

        AssertSeparateGroupLines(watchRaw, "vela:qa", ["vela:users", "vela:admins"]);

        // 3. Exec WebSocket upgrade path via KubernetesClientFactory.OpenExecWebSocketAsync
        var execRaw = await CaptureRawWireHeadersAsync(async kubeconfig =>
        {
            var factory = new KubernetesClientFactory(NullLogger<KubernetesClientFactory>.Instance, kubeconfig);
            try
            {
                using var _ = await factory.OpenExecWebSocketAsync(user, "/api/v1/namespaces/default/pods/p/exec?command=/bin/sh", CancellationToken.None);
            }
            catch
            {
                // Raw listener returns 403 after capturing the upgrade headers
            }
        }, "HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n");

        AssertSeparateGroupLines(execRaw, "vela:qa", ["vela:users", "vela:admins"]);
    }

    [Fact]
    public async Task RewritingStream_Expands_CommaJoined_Headers_Even_When_Split_Across_Writes()
    {
        using var sink = new MemoryStream();
        await using var rewriter = new ImpersonateGroupRewritingStream(sink);

        var raw = "GET /api/v1/nodes HTTP/1.1\r\nHost: localhost\r\nImpersonate-User: vela:qa\r\nImpersonate-Group: vela:users, vela:admins\r\n\r\nBODY";
        var bytes = Encoding.ASCII.GetBytes(raw);

        // Write in small 7-byte chunks to simulate fragmented writes
        for (var offset = 0; offset < bytes.Length; offset += 7)
        {
            var len = Math.Min(7, bytes.Length - offset);
            await rewriter.WriteAsync(bytes.AsMemory(offset, len));
        }

        var output = Encoding.ASCII.GetString(sink.ToArray());
        AssertSeparateGroupLines(output, "vela:qa", ["vela:users", "vela:admins"]);
        Assert.EndsWith("\r\n\r\nBODY", output);
    }

    [Theory]
    [InlineData("https://kubernetes.default.svc", "/api/v1/namespaces/cicd/pods/p/exec", "ws://kubernetes.default.svc:443/api/v1/namespaces/cicd/pods/p/exec")]
    [InlineData("https://192.168.1.201:6443", "/api/v1/namespaces/cicd/pods/p/exec", "ws://192.168.1.201:6443/api/v1/namespaces/cicd/pods/p/exec")]
    [InlineData("http://127.0.0.1:8080", "/api/v1/namespaces/cicd/pods/p/exec", "ws://127.0.0.1:8080/api/v1/namespaces/cicd/pods/p/exec")]
    public void BuildPlaintextExecUri_Preserves_Port_443_For_Default_Https(string baseUri, string pathAndQuery, string expected)
    {
        var actual = KubernetesClientFactory.BuildPlaintextExecUri(new Uri(baseUri), pathAndQuery);
        Assert.Equal(expected, actual.ToString());
    }

    private static async Task<string> CaptureRawWireHeadersAsync(Func<string, Task> act, string rawResponse)
    {
        var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        var port = ((IPEndPoint)listener.LocalEndpoint).Port;
        var kubeconfigPath = Path.Combine(Path.GetTempPath(), $"vela-raw-{Guid.NewGuid():N}.yaml");

        try
        {
            await File.WriteAllTextAsync(kubeconfigPath, $$"""
                apiVersion: v1
                kind: Config
                clusters:
                - name: raw
                  cluster:
                    server: http://127.0.0.1:{{port}}
                contexts:
                - name: raw-ctx
                  context:
                    cluster: raw
                    user: sa
                current-context: raw-ctx
                users:
                - name: sa
                  user:
                    token: synthetic-test-token
                """);

            var acceptTask = Task.Run(async () =>
            {
                using var tcp = await listener.AcceptTcpClientAsync();
                using var stream = tcp.GetStream();
                var buf = new byte[8192];
                var sb = new StringBuilder();
                while (!sb.ToString().Contains("\r\n\r\n", StringComparison.Ordinal))
                {
                    var n = await stream.ReadAsync(buf);
                    if (n == 0) break;
                    sb.Append(Encoding.ASCII.GetString(buf, 0, n));
                }

                var respBytes = Encoding.ASCII.GetBytes(rawResponse);
                await stream.WriteAsync(respBytes);
                await stream.FlushAsync();
                return sb.ToString();
            });

            await act(kubeconfigPath);
            return await acceptTask;
        }
        finally
        {
            listener.Stop();
            if (File.Exists(kubeconfigPath))
            {
                File.Delete(kubeconfigPath);
            }
        }
    }

    private static void AssertSeparateGroupLines(string rawHttpHeaders, string expectedUser, string[] expectedGroups)
    {
        var lines = rawHttpHeaders.Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
        Assert.Contains(lines, l => string.Equals(l, $"Impersonate-User: {expectedUser}", StringComparison.OrdinalIgnoreCase));

        var groupLines = lines
            .Where(l => l.StartsWith("Impersonate-Group:", StringComparison.OrdinalIgnoreCase))
            .Select(l => l["Impersonate-Group:".Length..].Trim())
            .ToArray();

        Assert.Equal(expectedGroups, groupLines);
        Assert.DoesNotContain(groupLines, g => g.Contains(','));
    }

    private sealed class CapturingInnerHandler : HttpMessageHandler
    {
        public HttpRequestMessage? LastRequest { get; private set; }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            LastRequest = request;
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK));
        }
    }
}
