using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Net.WebSockets;
using System.Security.Authentication;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using k8s;
using k8s.Autorest;
using Vela.Server.Auth;

namespace Vela.Server.Kubernetes;

public sealed class KubernetesClientFactory : IKubernetesClientFactory
{
    private readonly Lazy<KubernetesClientConfiguration> _baseConfig;
    private readonly ILogger<KubernetesClientFactory> _logger;
    private readonly string? _explicitKubeconfigPath;

    public KubernetesClientFactory(ILogger<KubernetesClientFactory> logger)
        : this(logger, null)
    {
    }

    public KubernetesClientFactory(ILogger<KubernetesClientFactory> logger, string? explicitKubeconfigPath)
    {
        _logger = logger;
        _explicitKubeconfigPath = explicitKubeconfigPath;
        _baseConfig = new Lazy<KubernetesClientConfiguration>(LoadBaseConfig);
    }

    public IKubernetes CreateForUser(VelaUserContext user)
    {
        ArgumentNullException.ThrowIfNull(user);
        var config = _baseConfig.Value;
        var targetIsTls = IsTlsHost(config.Host);
        var rootTransport = new RootTransportDelegatingHandler(CreateImpersonatingSocketsHttpHandler(config, targetIsTls));
        var impHandler = new ImpersonatingDelegatingHandler(user.ImpersonatedUser, user.EffectiveImpersonateGroups, targetIsTls);
        return new k8s.Kubernetes(config, impHandler, rootTransport);
    }

    public async Task<HttpResponseMessage> OpenWatchStreamAsync(
        VelaUserContext user,
        string pathAndQuery,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);
        var client = (k8s.Kubernetes)CreateForUser(user);
        try
        {
            var baseUri = client.BaseUri.ToString().TrimEnd('/');
            var request = new HttpRequestMessage(HttpMethod.Get, $"{baseUri}{pathAndQuery}");

            if (client.Credentials is not null)
            {
                await client.Credentials.ProcessHttpRequestAsync(request, cancellationToken);
            }

            var response = await client.HttpClient.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                var body = await response.Content.ReadAsStringAsync(cancellationToken);
                var ex = new HttpOperationException($"Kubernetes watch returned {(int)response.StatusCode}")
                {
                    Response = new HttpResponseMessageWrapper(response, body)
                };
                response.Dispose();
                client.Dispose();
                throw ex;
            }

            response.Content = new DisposingHttpContent(response.Content, client);
            return response;
        }
        catch
        {
            client.Dispose();
            throw;
        }
    }

    public async Task<WebSocket> OpenExecWebSocketAsync(
        VelaUserContext user,
        string pathAndQuery,
        CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(user);
        var config = _baseConfig.Value;
        using var k8sClient = (k8s.Kubernetes)CreateForUser(user);

        var wsBuilder = new ClientWebSocket();
        wsBuilder.Options.AddSubProtocol("v5.channel.k8s.io");
        wsBuilder.Options.AddSubProtocol("v4.channel.k8s.io");

        var targetIsTls = IsTlsHost(config.Host);
        var targetUri = BuildPlaintextExecUri(k8sClient.BaseUri, pathAndQuery);

        var statusCapture = new StatusCapturingHandler();
        var credHandler = new CredentialsDelegatingHandler(
            k8sClient.Credentials is null ? null : k8sClient.Credentials.ProcessHttpRequestAsync);
        var baseTransport = CreateImpersonatingSocketsHttpHandler(config, targetIsTls);

        credHandler.InnerHandler = new ImpersonatingDelegatingHandler(user.ImpersonatedUser, user.EffectiveImpersonateGroups, useTlsTransport: false)
        {
            InnerHandler = statusCapture
        };
        statusCapture.InnerHandler = baseTransport;

        using var invoker = new HttpMessageInvoker(credHandler, disposeHandler: true);
        try
        {
            await wsBuilder.ConnectAsync(targetUri, invoker, cancellationToken);
            return wsBuilder;
        }
        catch (Exception ex) when (statusCapture.LastStatusCode is { } code && (int)code >= 400)
        {
            wsBuilder.Dispose();
            throw new HttpOperationException($"Kubernetes exec returned {(int)code}", ex)
            {
                Response = new HttpResponseMessageWrapper(new HttpResponseMessage(code), string.Empty)
            };
        }
        catch
        {
            wsBuilder.Dispose();
            throw;
        }
    }

    private static bool IsTlsHost(string? host) =>
        !string.IsNullOrWhiteSpace(host) && host.StartsWith("https://", StringComparison.OrdinalIgnoreCase);

    public static Uri BuildPlaintextExecUri(Uri baseUri, string pathAndQuery)
    {
        var port = baseUri.IsDefaultPort && string.Equals(baseUri.Scheme, "https", StringComparison.OrdinalIgnoreCase)
            ? 443
            : baseUri.Port;

        var ub = new UriBuilder(baseUri)
        {
            Scheme = "ws",
            Port = port
        };
        var prefix = ub.Uri.ToString().TrimEnd('/');
        return new Uri($"{prefix}{pathAndQuery}");
    }

    internal static SocketsHttpHandler CreateImpersonatingSocketsHttpHandler(KubernetesClientConfiguration config, bool targetIsTls)
    {
        var clientCert = KubernetesClientCertHelper.TryLoadClientCertificate(config);

        return new SocketsHttpHandler
        {
            ConnectCallback = async (context, ct) =>
            {
                var socket = new Socket(SocketType.Stream, ProtocolType.Tcp) { NoDelay = true };
                try
                {
                    await socket.ConnectAsync(context.DnsEndPoint, ct);
                    Stream stream = new NetworkStream(socket, ownsSocket: true);

                    if (targetIsTls)
                    {
                        var sslStream = new SslStream(stream, leaveInnerStreamOpen: false,
                            (_, cert, chain, errors) =>
                            {
                                if (config.SkipTlsVerify)
                                {
                                    return true;
                                }
                                if (config.SslCaCerts is not null && config.SslCaCerts.Count > 0)
                                {
                                    return k8s.Kubernetes.CertificateValidationCallBack(null!, config.SslCaCerts, cert, chain, errors);
                                }
                                return errors == SslPolicyErrors.None;
                            });

                        var sslOpts = new SslClientAuthenticationOptions
                        {
                            TargetHost = context.DnsEndPoint.Host,
                            EnabledSslProtocols = SslProtocols.Tls12 | SslProtocols.Tls13,
                            ApplicationProtocols = [SslApplicationProtocol.Http11]
                        };
                        if (clientCert is not null)
                        {
                            sslOpts.ClientCertificates = [clientCert];
                        }

                        await sslStream.AuthenticateAsClientAsync(sslOpts, ct);
                        stream = sslStream;
                    }

                    return new ImpersonateGroupRewritingStream(stream);
                }
                catch
                {
                    socket.Dispose();
                    throw;
                }
            }
        };
    }

    private KubernetesClientConfiguration LoadBaseConfig()
    {
        var explicitKubeconfig = _explicitKubeconfigPath ?? Environment.GetEnvironmentVariable("VELA_KUBECONFIG");
        if (!string.IsNullOrWhiteSpace(explicitKubeconfig))
        {
            _logger.LogInformation("Loading Kubernetes client configuration from VELA_KUBECONFIG.");
            return KubernetesClientConfiguration.BuildConfigFromConfigFile(explicitKubeconfig);
        }

        if (KubernetesClientConfiguration.IsInCluster())
        {
            _logger.LogInformation("Using in-cluster Kubernetes client configuration.");
            return KubernetesClientConfiguration.InClusterConfig();
        }

        _logger.LogInformation("Not running in-cluster; loading default kubeconfig.");
        return KubernetesClientConfiguration.BuildConfigFromConfigFile();
    }
}

public sealed class ImpersonatingDelegatingHandler : DelegatingHandler
{
    private readonly string _impersonateUser;
    private readonly IReadOnlyList<string> _impersonateGroups;
    private readonly bool _useTlsTransport;

    public ImpersonatingDelegatingHandler(
        string impersonateUser,
        IReadOnlyList<string> impersonateGroups,
        bool useTlsTransport = false)
    {
        _impersonateUser = impersonateUser;
        _impersonateGroups = impersonateGroups;
        _useTlsTransport = useTlsTransport;
    }

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        // Force HTTP/1.1 so SocketsHttpHandler serializes text headers through ImpersonateGroupRewritingStream.
        request.Version = HttpVersion.Version11;
        request.VersionPolicy = HttpVersionPolicy.RequestVersionExact;

        // When ConnectCallback handles TLS, downgrade request scheme to http so SocketsHttpHandler
        // does not layer a second SslStream on top of our authenticated TLS stream.
        if (_useTlsTransport && request.RequestUri is not null &&
            string.Equals(request.RequestUri.Scheme, "https", StringComparison.OrdinalIgnoreCase))
        {
            var ub = new UriBuilder(request.RequestUri) { Scheme = "http" };
            request.RequestUri = ub.Uri;
        }

        request.Headers.Remove("Impersonate-User");
        request.Headers.Remove("Impersonate-Group");

        request.Headers.TryAddWithoutValidation("Impersonate-User", _impersonateUser);
        foreach (var group in _impersonateGroups)
        {
            request.Headers.TryAddWithoutValidation("Impersonate-Group", group);
        }

        return base.SendAsync(request, cancellationToken);
    }
}

/// <summary>
/// Wraps a connected HTTP/1.1 stream and expands any comma-joined
/// <c>Impersonate-Group: a, b</c> header line into separate header lines
/// because kube-apiserver does not split comma-separated group values.
/// </summary>
public sealed class ImpersonateGroupRewritingStream : Stream
{
    private static readonly byte[] HeaderEnd = "\r\n\r\n"u8.ToArray();
    private static readonly string[] HttpMethods =
        ["GET ", "POST ", "PUT ", "PATCH ", "DELETE ", "HEAD ", "OPTIONS "];

    private readonly Stream _inner;
    private readonly MemoryStream _headerBuffer = new();
    private bool _inHeaders;

    public ImpersonateGroupRewritingStream(Stream inner)
    {
        _inner = inner;
    }

    public override bool CanRead => _inner.CanRead;
    public override bool CanSeek => false;
    public override bool CanWrite => _inner.CanWrite;
    public override long Length => throw new NotSupportedException();
    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

    public override int Read(byte[] buffer, int offset, int count) => _inner.Read(buffer, offset, count);
    public override ValueTask<int> ReadAsync(Memory<byte> buffer, CancellationToken cancellationToken = default) =>
        _inner.ReadAsync(buffer, cancellationToken);
    public override Task<int> ReadAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
        _inner.ReadAsync(buffer, offset, count, cancellationToken);

    public override void Write(byte[] buffer, int offset, int count) =>
        WriteAsync(buffer.AsMemory(offset, count)).AsTask().GetAwaiter().GetResult();

    public override async ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
    {
        if (buffer.IsEmpty)
        {
            return;
        }

        if (!_inHeaders)
        {
            if (StartsWithHttpMethod(buffer.Span))
            {
                _inHeaders = true;
                _headerBuffer.SetLength(0);
            }
            else
            {
                await _inner.WriteAsync(buffer, cancellationToken);
                return;
            }
        }

        _headerBuffer.Write(buffer.Span);

        if (!TryConsumeHeaderBlock(out var rewrittenBytes, out var remaining))
        {
            if (_headerBuffer.Length > 64 * 1024)
            {
                _inHeaders = false;
                var flushBytes = _headerBuffer.ToArray();
                _headerBuffer.SetLength(0);
                await _inner.WriteAsync(flushBytes, cancellationToken);
            }
            return;
        }

        await _inner.WriteAsync(rewrittenBytes, cancellationToken);

        if (remaining.Length > 0)
        {
            await _inner.WriteAsync(remaining, cancellationToken);
        }
    }

    private bool TryConsumeHeaderBlock(out byte[] rewrittenBytes, out byte[] remaining)
    {
        var buffered = _headerBuffer.GetBuffer().AsSpan(0, (int)_headerBuffer.Length);
        var headerEndIdx = buffered.IndexOf(HeaderEnd);
        if (headerEndIdx < 0)
        {
            rewrittenBytes = [];
            remaining = [];
            return false;
        }

        var totalHeaderLen = headerEndIdx + HeaderEnd.Length;
        var headerText = Encoding.ASCII.GetString(buffered[..totalHeaderLen]);
        var rewritten = RewriteImpersonateGroupHeaders(headerText);
        rewrittenBytes = Encoding.ASCII.GetBytes(rewritten);
        remaining = buffered[totalHeaderLen..].ToArray();
        _headerBuffer.SetLength(0);
        _inHeaders = false;
        return true;
    }

    public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken) =>
        WriteAsync(buffer.AsMemory(offset, count), cancellationToken).AsTask();

    public override void Flush() => _inner.Flush();
    public override Task FlushAsync(CancellationToken cancellationToken) => _inner.FlushAsync(cancellationToken);
    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();
    public override void SetLength(long value) => throw new NotSupportedException();

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _headerBuffer.Dispose();
            _inner.Dispose();
        }
        base.Dispose(disposing);
    }

    public override async ValueTask DisposeAsync()
    {
        _headerBuffer.Dispose();
        await _inner.DisposeAsync();
        await base.DisposeAsync();
    }

    private static bool StartsWithHttpMethod(ReadOnlySpan<byte> span)
    {
        var len = Math.Min(8, span.Length);
        var prefix = Encoding.ASCII.GetString(span[..len]);
        foreach (var m in HttpMethods)
        {
            if (prefix.StartsWith(m, StringComparison.Ordinal))
            {
                return true;
            }
        }
        return false;
    }

    internal static string RewriteImpersonateGroupHeaders(string headerBlock)
    {
        const string headerPrefix = "Impersonate-Group:";
        var lines = headerBlock.Split("\r\n");
        var sb = new StringBuilder(headerBlock.Length + 64);

        for (var i = 0; i < lines.Length; i++)
        {
            var line = lines[i];
            if (line.StartsWith(headerPrefix, StringComparison.OrdinalIgnoreCase))
            {
                var rawValue = line[headerPrefix.Length..];
                var groups = rawValue.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
                foreach (var g in groups)
                {
                    sb.Append("Impersonate-Group: ").Append(g).Append("\r\n");
                }
                continue;
            }

            sb.Append(line);
            if (i < lines.Length - 1)
            {
                sb.Append("\r\n");
            }
        }

        return sb.ToString();
    }
}

internal static partial class KubernetesClientCertHelper
{
    public static X509Certificate2? TryLoadClientCertificate(KubernetesClientConfiguration config)
    {
        if (!string.IsNullOrWhiteSpace(config.ClientCertificateData) &&
            !string.IsNullOrWhiteSpace(config.ClientCertificateKeyData))
        {
            var certPem = Encoding.UTF8.GetString(Convert.FromBase64String(config.ClientCertificateData));
            var keyPem = Encoding.UTF8.GetString(Convert.FromBase64String(config.ClientCertificateKeyData));
            using var ephemeral = X509Certificate2.CreateFromPem(certPem, keyPem);
            return X509CertificateLoader.LoadPkcs12(ephemeral.Export(X509ContentType.Pkcs12), null);
        }

        if (!string.IsNullOrWhiteSpace(config.ClientCertificateFilePath) &&
            !string.IsNullOrWhiteSpace(config.ClientKeyFilePath))
        {
            using var ephemeral = X509Certificate2.CreateFromPemFile(config.ClientCertificateFilePath, config.ClientKeyFilePath);
            return X509CertificateLoader.LoadPkcs12(ephemeral.Export(X509ContentType.Pkcs12), null);
        }

        return null;
    }
}

internal sealed class RootTransportDelegatingHandler(SocketsHttpHandler transport) : DelegatingHandler
{
    private readonly HttpMessageInvoker _invoker = new(transport, disposeHandler: true);

    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken) =>
        _invoker.SendAsync(request, cancellationToken);

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _invoker.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal sealed class DisposingHttpContent(HttpContent inner, IDisposable owner) : HttpContent
{
    protected override Task SerializeToStreamAsync(Stream stream, TransportContext? context) =>
        inner.CopyToAsync(stream, context);

    protected override Task<Stream> CreateContentReadStreamAsync() =>
        inner.ReadAsStreamAsync();

    protected override bool TryComputeLength(out long length)
    {
        length = 0;
        return false;
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            inner.Dispose();
            owner.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal sealed class CredentialsDelegatingHandler(Func<HttpRequestMessage, CancellationToken, Task>? applyAuth) : DelegatingHandler
{
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        if (applyAuth is not null)
        {
            await applyAuth(request, cancellationToken);
        }
        return await base.SendAsync(request, cancellationToken);
    }
}

internal sealed class StatusCapturingHandler : DelegatingHandler
{
    public HttpStatusCode? LastStatusCode { get; private set; }

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        var response = await base.SendAsync(request, cancellationToken);
        LastStatusCode = response.StatusCode;
        return response;
    }
}
