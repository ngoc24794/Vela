using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Data.Sqlite;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Vela.Server.Configuration;
using Vela.Server.Data;

namespace Vela.Server.Tests;

[Collection("KubeEnv")]
public sealed class MutationsAndConfigTests : IAsyncLifetime
{
    private const string SyntheticSecretValue = "SYNTHETIC_TOP_SECRET_VALUE_XYZ_987";

    private FakeM4KubeApiServer _fakeKube = null!;
    private M4TestFactory _factory = null!;

    public async Task InitializeAsync()
    {
        _fakeKube = await FakeM4KubeApiServer.StartAsync();
        _factory = new M4TestFactory(_fakeKube.KubeconfigPath);
    }

    public async Task DisposeAsync()
    {
        await _factory.DisposeAsync();
        await _fakeKube.DisposeAsync();
    }

    [Fact]
    public async Task Workload_Mutations_Scale_Restart_Rollback_Delete_And_Audit_Work()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. Scale Deployment (success + impersonation headers)
        var scaleReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/deployments/api/scale")
        {
            Content = JsonContent.Create(new { replicas = 5, resourceVersion = "100" })
        };
        scaleReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var scaleResp = await client.SendAsync(scaleReq);
        Assert.Equal(HttpStatusCode.OK, scaleResp.StatusCode);
        var scaleJson = await scaleResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(5, scaleJson.GetProperty("replicas").GetInt32());

        // 2. Scale with stale resourceVersion -> 409 Conflict
        var staleScaleReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/deployments/api/scale")
        {
            Content = JsonContent.Create(new { replicas = 6, resourceVersion = "999" })
        };
        staleScaleReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var staleScaleResp = await client.SendAsync(staleScaleReq);
        Assert.Equal(HttpStatusCode.Conflict, staleScaleResp.StatusCode);

        // 3. Scale negative -> 400
        var negReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/deployments/api/scale")
        {
            Content = JsonContent.Create(new { replicas = -1 })
        };
        negReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.SendAsync(negReq)).StatusCode);

        // 4. Restart Deployment
        var restartReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/deployments/api/restart")
        {
            Content = JsonContent.Create(new { })
        };
        restartReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var restartResp = await client.SendAsync(restartReq);
        Assert.Equal(HttpStatusCode.OK, restartResp.StatusCode);

        // 5. Rollback Deployment to revision 1
        var rbReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/deployments/api/rollback")
        {
            Content = JsonContent.Create(new { revision = 1 })
        };
        rbReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var rbResp = await client.SendAsync(rbReq);
        Assert.Equal(HttpStatusCode.OK, rbResp.StatusCode);
        var rbJson = await rbResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(1, rbJson.GetProperty("targetRevision").GetInt32());
        Assert.Equal("api-rs-1", rbJson.GetProperty("targetReplicaSet").GetString());

        // 6. Delete Pod
        var delPodReq = new HttpRequestMessage(HttpMethod.Delete, "/api/v1/resources/pod/api-1?namespace=prod&propagationPolicy=Background&gracePeriodSeconds=10");
        delPodReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(delPodReq)).StatusCode);

        // 7. Verify Impersonation headers & Audit entries
        Assert.Contains(_fakeKube.Requests, r => r.Method == "PATCH" && r.ImpersonateUser == "vela:admin");

        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
        var actions = await db.AuditLogs.Select(a => a.Action).ToListAsync();
        Assert.Contains("scale", actions);
        Assert.Contains("restart", actions);
        Assert.Contains("rollback", actions);
        Assert.Contains("delete", actions);
    }

    [Fact]
    public async Task Yaml_Apply_Supports_DryRun_SSA_409_Conflict_And_Rejects_Identity_Mismatch()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        const string validYaml = """
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: prod
spec:
  replicas: 4
""";

        // 1. Dry-run does NOT write yaml_apply audit
        var dryReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = validYaml, resourceVersion = "100", dryRun = true })
        };
        dryReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var dryResp = await client.SendAsync(dryReq);
        Assert.Equal(HttpStatusCode.OK, dryResp.StatusCode);
        Assert.Contains(_fakeKube.Requests, r => r.Method == "PUT" && r.QueryString.Contains("dryRun=All") && r.QueryString.Contains("fieldManager=vela"));

        // 1b. Round-trip GET YAML (which includes status:) -> edit replicas -> PUT YAML succeeds without 409 or 500
        var getYamlJson = await (await client.GetAsync("/api/v1/resources/deployment/api/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        var roundTripYaml = getYamlJson.GetProperty("yaml").GetString()!.Replace("replicas: 2", "replicas: 3");
        var roundTripRv = getYamlJson.GetProperty("resourceVersion").GetString()!;
        var rtReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = roundTripYaml, resourceVersion = roundTripRv, dryRun = false })
        };
        rtReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var rtResp = await client.SendAsync(rtReq);
        Assert.Equal(HttpStatusCode.OK, rtResp.StatusCode);
        Assert.Contains(_fakeKube.Requests, r => r.Method == "PUT" && r.ContentType?.StartsWith("application/json", StringComparison.OrdinalIgnoreCase) == true && !r.Body.Contains("\"status\":", StringComparison.Ordinal));

        // 2. Real SSA apply writes yaml_apply audit (now at rv 102 after round-trip apply)
        var applyReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = validYaml, resourceVersion = "102", dryRun = false })
        };
        applyReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(applyReq)).StatusCode);

        // 3. Stale resourceVersion -> 409 with serverYaml for merge
        var conflictReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = validYaml, resourceVersion = "999", dryRun = false })
        };
        conflictReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var conflictResp = await client.SendAsync(conflictReq);
        Assert.Equal(HttpStatusCode.Conflict, conflictResp.StatusCode);
        var conflictJson = await conflictResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("K8S_CONFLICT", conflictJson.GetProperty("errorCode").GetString());
        Assert.False(string.IsNullOrWhiteSpace(conflictJson.GetProperty("serverYaml").GetString()));

        // 4. Identity mismatch -> 422
        const string badNameYaml = """
apiVersion: apps/v1
kind: Deployment
metadata:
  name: other-name
  namespace: prod
""";
        var badReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = badNameYaml, dryRun = false })
        };
        badReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await client.SendAsync(badReq)).StatusCode);
    }

    [Fact]
    public async Task Status_Only_ResourceVersion_Bumps_Succeed_While_Spec_And_Label_Conflicts_Return_409()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // Fetch initial YAML (rv=100, generation=2, labels={app: api}) and Deployment detail
        var detailJson = await (await client.GetAsync("/api/v1/namespaces/prod/deployments/api")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(2L, detailJson.GetProperty("generation").GetInt64());
        Assert.Equal(2L, detailJson.GetProperty("summary").GetProperty("generation").GetInt64());

        var getJson = await (await client.GetAsync("/api/v1/resources/deployment/api/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(2L, getJson.GetProperty("generation").GetInt64());
        var yamlRv100 = getJson.GetProperty("yaml").GetString()!;
        var rv100 = getJson.GetProperty("resourceVersion").GetString()!;

        // 1. Status-only bump on server (rv=150, generation still 2, labels unchanged) -> Apply succeeds
        _fakeKube.DeploymentResourceVersion = "150";
        var editedYaml = yamlRv100.Replace("replicas: 2", "replicas: 3");
        var statusBumpReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = editedYaml, resourceVersion = rv100, dryRun = false })
        };
        statusBumpReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var statusBumpResp = await client.SendAsync(statusBumpReq);
        Assert.Equal(HttpStatusCode.OK, statusBumpResp.StatusCode);

        // 2. Concurrent spec change (generation bumped 2 -> 3) -> 409 Conflict
        _fakeKube.DeploymentResourceVersion = "160";
        _fakeKube.DeploymentGeneration = 3;
        var specConflictReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = editedYaml, resourceVersion = rv100, dryRun = false })
        };
        specConflictReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.Conflict, (await client.SendAsync(specConflictReq)).StatusCode);

        // 3. Concurrent label change (same generation=2, different labels) -> 409 Conflict
        _fakeKube.DeploymentGeneration = 2;
        _fakeKube.DeploymentLabels["team"] = "core";
        var labelConflictReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = editedYaml, resourceVersion = rv100, dryRun = false })
        };
        labelConflictReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.Conflict, (await client.SendAsync(labelConflictReq)).StatusCode);
        _fakeKube.DeploymentLabels.Remove("team");

        // 4. Scale, Restart, Rollback with status-only rv bump (generation matches) succeed; spec bump returns 409
        _fakeKube.DeploymentResourceVersion = "170";
        foreach (var (url, body) in new (string, object)[]
        {
            ("/api/v1/namespaces/prod/deployments/api/scale", new { replicas = 4, resourceVersion = "100", generation = 2L }),
            ("/api/v1/namespaces/prod/deployments/api/restart", new { resourceVersion = "100", generation = 2L }),
            ("/api/v1/namespaces/prod/deployments/api/rollback", new { revision = 1, resourceVersion = "100", generation = 2L })
        })
        {
            var req = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(body) };
            req.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(req)).StatusCode);
        }

        _fakeKube.DeploymentGeneration = 4;
        var staleSpecScale = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/deployments/api/scale")
        {
            Content = JsonContent.Create(new { replicas = 5, resourceVersion = "100", generation = 2L })
        };
        staleSpecScale.Headers.Add("X-CSRF-TOKEN", csrf);
        var staleSpecScaleResp = await client.SendAsync(staleSpecScale);
        Assert.Equal(HttpStatusCode.Conflict, staleSpecScaleResp.StatusCode);
        var scaleConflictJson = await staleSpecScaleResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("102", scaleConflictJson.GetProperty("serverResourceVersion").GetString());
        Assert.Equal(4L, scaleConflictJson.GetProperty("serverGeneration").GetInt64());

        // 5. Z3 Merge Flow: true spec conflict -> 409 with serverGeneration -> merged YAML (with stale embedded rv/gen) + request.generation succeeds across status-only rv bump -> second spec bump still 409
        _fakeKube.DeploymentResourceVersion = "200";
        _fakeKube.DeploymentGeneration = 5;
        var conflictApplyReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = editedYaml, resourceVersion = rv100, dryRun = false })
        };
        conflictApplyReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var conflictApplyResp = await client.SendAsync(conflictApplyReq);
        Assert.Equal(HttpStatusCode.Conflict, conflictApplyResp.StatusCode);
        var conflictBody = await conflictApplyResp.Content.ReadFromJsonAsync<JsonElement>();
        var conflictRv = conflictBody.GetProperty("serverResourceVersion").GetString()!;
        var conflictGen = conflictBody.GetProperty("serverGeneration").GetInt64();
        Assert.Equal("200", conflictRv);
        Assert.Equal(5L, conflictGen);

        // Status-only rv bump happens between 409 and "Apply Merged Result"
        _fakeKube.DeploymentResourceVersion = "215";
        var mergedYamlWithStaleDraftMeta = editedYaml; // still has rv=100 and generation=2 embedded
        var mergeApplyReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = mergedYamlWithStaleDraftMeta, resourceVersion = conflictRv, generation = conflictGen, dryRun = false })
        };
        mergeApplyReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var mergeApplyResp = await client.SendAsync(mergeApplyReq);
        Assert.Equal(HttpStatusCode.OK, mergeApplyResp.StatusCode);

        // Verify exact stripped PUT JSON payload for status-bump apply and merged apply
        var putRequests = _fakeKube.Requests
            .Where(r => r.Method == "PUT" && r.Path == "/apis/apps/v1/namespaces/prod/deployments/api")
            .ToList();
        Assert.Equal(2, putRequests.Count);
        foreach (var p in putRequests)
        {
            using var doc = JsonDocument.Parse(p.Body);
            var rootEl = doc.RootElement;
            Assert.Equal("apps/v1", rootEl.GetProperty("apiVersion").GetString());
            Assert.Equal("Deployment", rootEl.GetProperty("kind").GetString());
            Assert.False(rootEl.TryGetProperty("status", out _));
            var metaEl = rootEl.GetProperty("metadata");
            Assert.False(metaEl.TryGetProperty("managedFields", out _));
            Assert.False(metaEl.TryGetProperty("generation", out _));
            Assert.False(metaEl.TryGetProperty("selfLink", out _));
            Assert.Equal("dep-uid-1", metaEl.GetProperty("uid").GetString());
            Assert.True(metaEl.TryGetProperty("creationTimestamp", out _));
        }
        using (var lastDoc = JsonDocument.Parse(putRequests[^1].Body))
        {
            Assert.Equal("215", lastDoc.RootElement.GetProperty("metadata").GetProperty("resourceVersion").GetString());
        }

        // Second real spec change in between -> still 409
        _fakeKube.DeploymentResourceVersion = "225";
        _fakeKube.DeploymentGeneration = 6;
        var secondSpecConflictReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = mergedYamlWithStaleDraftMeta, resourceVersion = conflictRv, generation = conflictGen, dryRun = false })
        };
        secondSpecConflictReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.Conflict, (await client.SendAsync(secondSpecConflictReq)).StatusCode);
    }

    [Fact]
    public async Task Yaml_Replace_Removes_Env_Label_ContainerPort_ServicePort_And_ConfigMapKey()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. Deployment: remove label 'remove-me', env 'B', and containerPort 9090
        var depGet = await (await client.GetAsync("/api/v1/resources/deployment/api/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        var depRv = depGet.GetProperty("resourceVersion").GetString()!;
        const string depEditedYaml = """
apiVersion: apps/v1
kind: Deployment
metadata:
  name: api
  namespace: prod
  labels:
    app: api
spec:
  replicas: 2
  template:
    metadata:
      labels:
        app: api
    spec:
      containers:
      - name: api
        image: nginx:1.27
        env:
        - name: A
          value: "1"
        ports:
        - containerPort: 80
""";
        // Dry-run must NOT mutate
        var dryDepReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = depEditedYaml, resourceVersion = depRv, dryRun = true })
        };
        dryDepReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(dryDepReq)).StatusCode);
        Assert.True(_fakeKube.DeploymentLabels.ContainsKey("remove-me"));
        Assert.True(_fakeKube.DeploymentEnv.ContainsKey("B"));
        Assert.Contains(9090, _fakeKube.DeploymentContainerPorts);

        // Real PUT replace removes label, env B, and containerPort 9090
        var realDepReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/deployment/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = depEditedYaml, resourceVersion = depRv, dryRun = false })
        };
        realDepReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(realDepReq)).StatusCode);
        var depAfter = await (await client.GetAsync("/api/v1/resources/deployment/api/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        var depAfterYaml = depAfter.GetProperty("yaml").GetString()!;
        Assert.DoesNotContain("remove-me", depAfterYaml);
        Assert.DoesNotContain("name: B", depAfterYaml);
        Assert.DoesNotContain("9090", depAfterYaml);
        Assert.Contains("name: A", depAfterYaml);

        // 2. Service: change port 80 -> 8080 (with clusterIP omitted in submitted YAML)
        var svcGet = await (await client.GetAsync("/api/v1/resources/service/api/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        var svcRv = svcGet.GetProperty("resourceVersion").GetString()!;
        const string svcEditedYaml = """
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: prod
spec:
  type: ClusterIP
  ports:
  - name: http
    port: 8080
    targetPort: 80
    protocol: TCP
""";
        var svcReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/service/api/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = svcEditedYaml, resourceVersion = svcRv, dryRun = false })
        };
        svcReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var svcResp = await client.SendAsync(svcReq);
        Assert.Equal(HttpStatusCode.OK, svcResp.StatusCode);
        var svcAfter = await (await client.GetAsync("/api/v1/resources/service/api/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        var svcAfterYaml = svcAfter.GetProperty("yaml").GetString()!;
        Assert.Contains("port: 8080", svcAfterYaml);
        Assert.DoesNotContain("port: 80\n", svcAfterYaml);
        Assert.Contains("clusterIP: 10.96.0.10", svcAfterYaml);

        // 3. ConfigMap: remove key DROP_KEY
        var cmGet = await (await client.GetAsync("/api/v1/resources/configmap/app-cfg/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        var cmRv = cmGet.GetProperty("resourceVersion").GetString()!;
        const string cmEditedYaml = """
apiVersion: v1
kind: ConfigMap
metadata:
  name: app-cfg
  namespace: prod
data:
  LOG_LEVEL: info
""";
        var cmReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/resources/configmap/app-cfg/yaml?namespace=prod")
        {
            Content = JsonContent.Create(new { yaml = cmEditedYaml, resourceVersion = cmRv, dryRun = false })
        };
        cmReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(cmReq)).StatusCode);
        var cmAfter = await (await client.GetAsync("/api/v1/resources/configmap/app-cfg/yaml?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        var cmAfterYaml = cmAfter.GetProperty("yaml").GetString()!;
        Assert.DoesNotContain("DROP_KEY", cmAfterYaml);
        Assert.Contains("LOG_LEVEL: info", cmAfterYaml);
    }

    [Fact]
    public async Task ConfigMap_Crud_Immutable_And_1MiB_Limit_Work()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        var cmListResp = await client.GetAsync("/api/v1/namespaces/prod/configmaps");
        Assert.Equal(HttpStatusCode.OK, cmListResp.StatusCode);
        var cmListText = await cmListResp.Content.ReadAsStringAsync();
        Assert.DoesNotContain("\"info\"", cmListText);
        Assert.DoesNotContain("\"old\"", cmListText);
        var cmListJson = JsonDocument.Parse(cmListText).RootElement;
        var cmItem = cmListJson.GetProperty("items")[0];
        Assert.Equal(2, cmItem.GetProperty("keyCount").GetInt32());
        var cmKeys = cmItem.GetProperty("keys").EnumerateArray().Select(e => e.GetString()!).ToArray();
        Assert.Equal(["DROP_KEY", "LOG_LEVEL"], cmKeys);
        Assert.Equal(HttpStatusCode.OK, (await client.GetAsync("/api/v1/namespaces/prod/configmaps/app-cfg")).StatusCode);

        // Create ConfigMap
        var createReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/configmaps")
        {
            Content = JsonContent.Create(new { name = "new-cfg", data = new Dictionary<string, string> { ["KEY"] = "val" } })
        };
        createReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.Created, (await client.SendAsync(createReq)).StatusCode);

        // Exceed 1 MiB -> 422
        var bigReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/configmaps")
        {
            Content = JsonContent.Create(new { name = "big-cfg", data = new Dictionary<string, string> { ["BIG"] = new string('a', 1024 * 1024 + 10) } })
        };
        bigReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await client.SendAsync(bigReq)).StatusCode);

        // Immutable ConfigMap update -> 422
        _fakeKube.ConfigMapImmutable = true;
        var updReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/namespaces/prod/configmaps/app-cfg")
        {
            Content = JsonContent.Create(new { data = new Dictionary<string, string> { ["KEY"] = "new" } })
        };
        updReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await client.SendAsync(updReq)).StatusCode);
    }

    [Fact]
    public async Task Secret_Never_Leaks_Values_Except_On_Authorized_Reveal_And_Typed_Validation_Works()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. List, Detail, and YAML GET must NEVER contain the secret value
        var listText = await (await client.GetAsync("/api/v1/namespaces/prod/secrets")).Content.ReadAsStringAsync();
        var detailText = await (await client.GetAsync("/api/v1/namespaces/prod/secrets/db-secret")).Content.ReadAsStringAsync();
        var yamlText = await (await client.GetAsync("/api/v1/resources/secret/db-secret/yaml?namespace=prod")).Content.ReadAsStringAsync();

        Assert.DoesNotContain(SyntheticSecretValue, listText);
        Assert.DoesNotContain(SyntheticSecretValue, detailText);
        Assert.DoesNotContain(SyntheticSecretValue, yamlText);
        Assert.Contains("API_KEY", detailText);

        // 2. Reveal returns value with Cache-Control: no-store and audits key name ONLY
        var revReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/secrets/db-secret/reveal")
        {
            Content = JsonContent.Create(new { key = "API_KEY" })
        };
        revReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var revResp = await client.SendAsync(revReq);
        Assert.Equal(HttpStatusCode.OK, revResp.StatusCode);
        Assert.Contains("no-store", revResp.Headers.CacheControl?.ToString() ?? string.Empty);
        var revJson = await revResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(SyntheticSecretValue, revJson.GetProperty("value").GetString());

        // 3. Typed TLS Secret with generated ephemeral self-signed X.509 cert
        var (certPem, keyPem) = CreateEphemeralSelfSignedCert();
        var tlsReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/secrets")
        {
            Content = JsonContent.Create(new
            {
                name = "tls-cert",
                type = "kubernetes.io/tls",
                fields = new Dictionary<string, string> { ["tls.crt"] = certPem, ["tls.key"] = keyPem }
            })
        };
        tlsReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var tlsResp = await client.SendAsync(tlsReq);
        Assert.Equal(HttpStatusCode.Created, tlsResp.StatusCode);
        var tlsJson = await tlsResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Contains("CN=vela.test", tlsJson.GetProperty("tlsSummary").GetProperty("subject").GetString());

        // 4. Invalid TLS Secret -> 422
        var badTlsReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/secrets")
        {
            Content = JsonContent.Create(new
            {
                name = "bad-tls",
                type = "kubernetes.io/tls",
                fields = new Dictionary<string, string> { ["tls.crt"] = "not-a-cert", ["tls.key"] = "not-a-key" }
            })
        };
        badTlsReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await client.SendAsync(badTlsReq)).StatusCode);

        // 5. Docker registry builder
        var dockerReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/secrets")
        {
            Content = JsonContent.Create(new
            {
                name = "reg-cred",
                type = "kubernetes.io/dockerconfigjson",
                dockerRegistry = new { server = "ghcr.io", username = "bot", password = SyntheticSecretValue }
            })
        };
        dockerReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.Created, (await client.SendAsync(dockerReq)).StatusCode);

        // 6. Delete Secret requires confirmName
        var badDel = new HttpRequestMessage(HttpMethod.Delete, "/api/v1/namespaces/prod/secrets/db-secret")
        {
            Content = JsonContent.Create(new { confirmName = "wrong-name" })
        };
        badDel.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.BadRequest, (await client.SendAsync(badDel)).StatusCode);

        var okDel = new HttpRequestMessage(HttpMethod.Delete, "/api/v1/namespaces/prod/secrets/db-secret")
        {
            Content = JsonContent.Create(new { confirmName = "db-secret" })
        };
        okDel.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(okDel)).StatusCode);

        // 7. Verify NO secret value ever entered AuditLogs
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
        var auditRows = await db.AuditLogs.ToListAsync();
        Assert.Contains(auditRows, a => a.Action == "secret_reveal" && (a.RequestSummaryJson ?? "").Contains("API_KEY"));
        Assert.All(auditRows, a =>
        {
            Assert.DoesNotContain(SyntheticSecretValue, a.RequestSummaryJson ?? string.Empty);
            Assert.DoesNotContain(SyntheticSecretValue, a.ErrorMessage ?? string.Empty);
        });
    }

    [Fact]
    public async Task Restricted_User_Reveal_And_Mutations_Return_403_And_Write_Denied_Audit()
    {
        using var adminClient = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var adminCsrf = await LoginAsync(adminClient, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // Create restricted user
        var createUser = new HttpRequestMessage(HttpMethod.Post, "/api/v1/admin/users")
        {
            Content = JsonContent.Create(new
            {
                username = "restricted",
                displayName = "Restricted",
                password = "RestrictedPassword!123",
                velaRole = "vela-user",
                groupIds = Array.Empty<Guid>(),
                mustChangePassword = false
            })
        };
        createUser.Headers.Add("X-CSRF-TOKEN", adminCsrf);
        Assert.Equal(HttpStatusCode.Created, (await adminClient.SendAsync(createUser)).StatusCode);

        using var userClient = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var userCsrf = await LoginAsync(userClient, "restricted", "RestrictedPassword!123", null);

        var revReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/secrets/db-secret/reveal")
        {
            Content = JsonContent.Create(new { key = "API_KEY" })
        };
        revReq.Headers.Add("X-CSRF-TOKEN", userCsrf);
        var resp = await userClient.SendAsync(revReq);
        Assert.Equal(HttpStatusCode.Forbidden, resp.StatusCode);

        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
        Assert.Contains(db.AuditLogs, a => a.ActorUsername == "restricted" && a.Action == "secret_reveal" && a.Status == "denied" && a.K8sStatusCode == 403);
    }

    [Fact]
    public async Task All_Kubernetes_Secret_Types_Custom_Types_Annotations_And_Tls_List_Summary_Work()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        async Task<HttpResponseMessage> PostSecretAsync(object payload)
        {
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/secrets")
            {
                Content = JsonContent.Create(payload)
            };
            req.Headers.Add("X-CSRF-TOKEN", csrf);
            return await client.SendAsync(req);
        }

        // 1. kubernetes.io/dockercfg (builder + raw JSON + invalid JSON)
        var dockercfgBuilderResp = await PostSecretAsync(new
        {
            name = "dockercfg-builder",
            type = "kubernetes.io/dockercfg",
            dockerRegistry = new { server = "ghcr.io", username = "bot", password = SyntheticSecretValue }
        });
        Assert.Equal(HttpStatusCode.Created, dockercfgBuilderResp.StatusCode);

        var dockercfgRawResp = await PostSecretAsync(new
        {
            name = "dockercfg-raw",
            type = "kubernetes.io/dockercfg",
            fields = new Dictionary<string, string>
            {
                [".dockercfg"] = """{"https://index.docker.io/v1/":{"auth":"dXNlcjpwYXNz"}}"""
            }
        });
        Assert.Equal(HttpStatusCode.Created, dockercfgRawResp.StatusCode);

        var dockercfgBadResp = await PostSecretAsync(new
        {
            name = "dockercfg-bad",
            type = "kubernetes.io/dockercfg",
            fields = new Dictionary<string, string> { [".dockercfg"] = "[]" }
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, dockercfgBadResp.StatusCode);

        // 2. bootstrap.kubernetes.io/token (valid + invalid formats)
        var bootstrapOkResp = await PostSecretAsync(new
        {
            name = "bootstrap-token-abcdef",
            type = "bootstrap.kubernetes.io/token",
            fields = new Dictionary<string, string>
            {
                ["token-id"] = "abcdef",
                ["token-secret"] = "0123456789abcdef",
                ["expiration"] = "2026-12-31T23:59:59Z",
                ["description"] = "node bootstrap token",
                ["usage-bootstrap-authentication"] = "true"
            }
        });
        Assert.Equal(HttpStatusCode.Created, bootstrapOkResp.StatusCode);

        var bootstrapBadIdResp = await PostSecretAsync(new
        {
            name = "bootstrap-bad-id",
            type = "bootstrap.kubernetes.io/token",
            fields = new Dictionary<string, string>
            {
                ["token-id"] = "bad",
                ["token-secret"] = "0123456789abcdef"
            }
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, bootstrapBadIdResp.StatusCode);

        var bootstrapBadExpResp = await PostSecretAsync(new
        {
            name = "bootstrap-bad-exp",
            type = "bootstrap.kubernetes.io/token",
            fields = new Dictionary<string, string>
            {
                ["token-id"] = "abcdef",
                ["token-secret"] = "0123456789abcdef",
                ["expiration"] = "not-a-timestamp"
            }
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, bootstrapBadExpResp.StatusCode);

        // 3. kubernetes.io/service-account-token with annotation (no manual token) vs missing both
        var saAnnotResp = await PostSecretAsync(new
        {
            name = "sa-token-annot",
            type = "kubernetes.io/service-account-token",
            annotations = new Dictionary<string, string>
            {
                ["kubernetes.io/service-account.name"] = "deployer-sa"
            }
        });
        Assert.Equal(HttpStatusCode.Created, saAnnotResp.StatusCode);
        var saJson = await saAnnotResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("deployer-sa", saJson.GetProperty("annotations").GetProperty("kubernetes.io/service-account.name").GetString());

        var saMissingResp = await PostSecretAsync(new
        {
            name = "sa-token-missing",
            type = "kubernetes.io/service-account-token",
            fields = new Dictionary<string, string>()
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, saMissingResp.StatusCode);

        // 4. kubernetes.io/basic-auth (password-only, both, neither)
        Assert.Equal(HttpStatusCode.Created, (await PostSecretAsync(new
        {
            name = "basic-pass-only",
            type = "kubernetes.io/basic-auth",
            fields = new Dictionary<string, string> { ["password"] = SyntheticSecretValue }
        })).StatusCode);

        Assert.Equal(HttpStatusCode.Created, (await PostSecretAsync(new
        {
            name = "basic-both",
            type = "kubernetes.io/basic-auth",
            fields = new Dictionary<string, string> { ["username"] = "admin", ["password"] = SyntheticSecretValue }
        })).StatusCode);

        Assert.Equal(HttpStatusCode.UnprocessableEntity, (await PostSecretAsync(new
        {
            name = "basic-empty",
            type = "kubernetes.io/basic-auth",
            fields = new Dictionary<string, string> { ["other"] = "val" }
        })).StatusCode);

        // 5. kubernetes.io/ssh-auth with optional keys
        Assert.Equal(HttpStatusCode.Created, (await PostSecretAsync(new
        {
            name = "ssh-cred",
            type = "kubernetes.io/ssh-auth",
            fields = new Dictionary<string, string>
            {
                ["ssh-privatekey"] = "-----BEGIN OPENSSH PRIVATE KEY-----\nfake\n-----END OPENSSH PRIVATE KEY-----",
                ["ssh-publickey"] = "ssh-ed25519 AAAA...",
                ["known_hosts"] = "github.com ssh-ed25519 AAAA..."
            }
        })).StatusCode);

        // 6. Custom Secret type (create + update) and invalid type syntax
        var customCreateResp = await PostSecretAsync(new
        {
            name = "custom-cred",
            type = "company.com/custom-token",
            fields = new Dictionary<string, string> { ["api-token"] = SyntheticSecretValue }
        });
        Assert.Equal(HttpStatusCode.Created, customCreateResp.StatusCode);
        var customJson = await customCreateResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("company.com/custom-token", customJson.GetProperty("type").GetString());

        var customUpdateReq = new HttpRequestMessage(HttpMethod.Put, "/api/v1/namespaces/prod/secrets/db-secret")
        {
            Content = JsonContent.Create(new
            {
                type = "company.com/custom-token",
                fields = new Dictionary<string, string> { ["api-token"] = "updated-token" }
            })
        };
        customUpdateReq.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(customUpdateReq)).StatusCode);

        var invalidTypeResp = await PostSecretAsync(new
        {
            name = "bad-type",
            type = "invalid type!",
            fields = new Dictionary<string, string> { ["k"] = "v" }
        });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, invalidTypeResp.StatusCode);
        var invalidTypeBody = await invalidTypeResp.Content.ReadAsStringAsync();
        Assert.Contains("INVALID_SECRET_TYPE", invalidTypeBody);

        // 7. TLS Secret summary includes tlsSummary.daysLeft in BOTH list and detail without leaking tls.key
        var (certPem, keyPem) = CreateEphemeralSelfSignedCert();
        _fakeKube.SecretType = "kubernetes.io/tls";
        _fakeKube.SecretDataB64.Clear();
        _fakeKube.SecretDataB64["tls.crt"] = Convert.ToBase64String(Encoding.UTF8.GetBytes(certPem));
        _fakeKube.SecretDataB64["tls.key"] = Convert.ToBase64String(Encoding.UTF8.GetBytes(keyPem));

        var tlsListText = await (await client.GetAsync("/api/v1/namespaces/prod/secrets")).Content.ReadAsStringAsync();
        Assert.DoesNotContain("PRIVATE KEY", tlsListText);
        var tlsListJson = JsonDocument.Parse(tlsListText).RootElement;
        var tlsListItem = tlsListJson.GetProperty("items")[0];
        var listSummary = tlsListItem.GetProperty("tlsSummary");
        Assert.Contains("CN=vela.test", listSummary.GetProperty("subject").GetString());
        Assert.InRange(listSummary.GetProperty("daysLeft").GetInt32(), 28, 31);

        var tlsDetailText = await (await client.GetAsync("/api/v1/namespaces/prod/secrets/db-secret")).Content.ReadAsStringAsync();
        Assert.DoesNotContain("PRIVATE KEY", tlsDetailText);
        var tlsDetailJson = JsonDocument.Parse(tlsDetailText).RootElement;
        Assert.InRange(tlsDetailJson.GetProperty("tlsSummary").GetProperty("daysLeft").GetInt32(), 28, 31);
    }

    [Fact]
    public async Task Tls_Inspect_And_Renew_Workflow_Validates_KeyPair_Pfx_And_Audits_Metadata_Only()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        var (certPem, keyPem, pfxB64) = CreateEphemeralCertWithSanAndPfx("PfxPass!123");
        var (_, otherKeyPem, _) = CreateEphemeralCertWithSanAndPfx("Other!123");

        async Task<HttpResponseMessage> PostJsonAsync(string url, object payload)
        {
            var req = new HttpRequestMessage(HttpMethod.Post, url) { Content = JsonContent.Create(payload) };
            req.Headers.Add("X-CSRF-TOKEN", csrf);
            return await client.SendAsync(req);
        }

        // 1. Valid PEM inspect
        var inspectOk = await PostJsonAsync("/api/v1/tls/inspect", new { tlsCrt = certPem, tlsKey = keyPem });
        Assert.Equal(HttpStatusCode.OK, inspectOk.StatusCode);
        Assert.Contains("no-store", inspectOk.Headers.CacheControl?.ToString() ?? string.Empty);
        var okJson = await inspectOk.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(okJson.GetProperty("valid").GetBoolean());
        Assert.True(okJson.GetProperty("keyPairMatch").GetBoolean());
        Assert.StartsWith("RSA ", okJson.GetProperty("keyAlgorithm").GetString());
        Assert.Equal(1, okJson.GetProperty("chainCount").GetInt32());
        Assert.Contains("CN=vela.test", okJson.GetProperty("issuer").GetString());
        Assert.Contains("vela.test", okJson.GetProperty("subjectAlternativeNames").EnumerateArray().Select(e => e.GetString()));

        // 2. Mismatched key -> valid=true, keyPairMatch=false
        var inspectMismatch = await PostJsonAsync("/api/v1/tls/inspect", new { tlsCrt = certPem, tlsKey = otherKeyPem });
        Assert.Equal(HttpStatusCode.OK, inspectMismatch.StatusCode);
        var mismatchJson = await inspectMismatch.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(mismatchJson.GetProperty("valid").GetBoolean());
        Assert.False(mismatchJson.GetProperty("keyPairMatch").GetBoolean());

        // 3. Valid PFX with passphrase
        var inspectPfx = await PostJsonAsync("/api/v1/tls/inspect", new { pfxBase64 = pfxB64, pfxPassword = "PfxPass!123" });
        Assert.Equal(HttpStatusCode.OK, inspectPfx.StatusCode);
        var pfxJson = await inspectPfx.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(pfxJson.GetProperty("valid").GetBoolean());
        Assert.True(pfxJson.GetProperty("keyPairMatch").GetBoolean());
        Assert.Contains("BEGIN CERTIFICATE", pfxJson.GetProperty("extractedTlsCrt").GetString());
        Assert.Contains("BEGIN PRIVATE KEY", pfxJson.GetProperty("extractedTlsKey").GetString());

        // 4. Invalid PEM -> valid=false
        var inspectBad = await PostJsonAsync("/api/v1/tls/inspect", new { tlsCrt = "not-a-pem" });
        Assert.Equal(HttpStatusCode.OK, inspectBad.StatusCode);
        Assert.False((await inspectBad.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("valid").GetBoolean());

        // 5. Renew TLS rejects mismatched key -> 422 TLS_KEY_MISMATCH
        var renewMismatch = await PostJsonAsync("/api/v1/namespaces/prod/secrets/db-secret/renew-tls",
            new { tlsCrt = certPem, tlsKey = otherKeyPem });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, renewMismatch.StatusCode);
        Assert.Contains("TLS_KEY_MISMATCH", await renewMismatch.Content.ReadAsStringAsync());

        // 6. Renew TLS succeeds, preserves labels/annotations/extra keys, and audits metadata ONLY
        _fakeKube.SecretType = "kubernetes.io/tls";
        var renewOk = await PostJsonAsync("/api/v1/namespaces/prod/secrets/db-secret/renew-tls",
            new { tlsCrt = certPem, tlsKey = keyPem, caCrt = certPem });
        Assert.Equal(HttpStatusCode.OK, renewOk.StatusCode);
        var renewJson = await renewOk.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("db", renewJson.GetProperty("labels").GetProperty("app").GetString());
        Assert.Equal("platform", renewJson.GetProperty("annotations").GetProperty("owner").GetString());
        var keyNames = renewJson.GetProperty("keys").EnumerateArray().Select(k => k.GetProperty("name").GetString()).ToArray();
        Assert.Contains("API_KEY", keyNames);
        Assert.Contains("tls.crt", keyNames);
        Assert.Contains("tls.key", keyNames);
        Assert.Contains("ca.crt", keyNames);
        Assert.Contains("CN=vela.test", renewJson.GetProperty("tlsSummary").GetProperty("issuer").GetString());

        // 7. Immutable secret cannot be renewed -> 422
        _fakeKube.SecretImmutable = true;
        var renewImmutable = await PostJsonAsync("/api/v1/namespaces/prod/secrets/db-secret/renew-tls",
            new { tlsCrt = certPem, tlsKey = keyPem });
        Assert.Equal(HttpStatusCode.UnprocessableEntity, renewImmutable.StatusCode);

        // 8. Verify audit log contains secret_tls_renew and NO private key or PFX password
        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
        var renewAudit = await db.AuditLogs.FirstOrDefaultAsync(a => a.Action == "secret_tls_renew");
        Assert.NotNull(renewAudit);
        Assert.DoesNotContain("PRIVATE KEY", renewAudit.RequestSummaryJson ?? string.Empty);
        Assert.DoesNotContain("PfxPass!123", renewAudit.RequestSummaryJson ?? string.Empty);
    }

    [Fact]
    public async Task CertManager_Status_Certificates_And_Ingress_Attach_Work_And_Degrade_Gracefully()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        // 1. Installed=true status & certificates (with challenge error)
        var statusResp = await client.GetAsync("/api/v1/cert-manager/status?namespace=prod");
        Assert.Equal(HttpStatusCode.OK, statusResp.StatusCode);
        var statusJson = await statusResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(statusJson.GetProperty("installed").GetBoolean());
        Assert.Equal("letsencrypt-prod", statusJson.GetProperty("clusterIssuers")[0].GetProperty("name").GetString());
        Assert.Equal("prod-issuer", statusJson.GetProperty("issuers")[0].GetProperty("name").GetString());

        var certsResp = await client.GetAsync("/api/v1/cert-manager/certificates?namespace=prod");
        Assert.Equal(HttpStatusCode.OK, certsResp.StatusCode);
        var certsJson = await certsResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(certsJson.GetProperty("installed").GetBoolean());
        var certItem = certsJson.GetProperty("items")[0];
        Assert.Equal("api-cert", certItem.GetProperty("name").GetString());
        Assert.Contains("Waiting for HTTP-01", certItem.GetProperty("challengeError").GetString());

        // 2. Upsert Certificate + attach to Ingress
        var upsertReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cert-manager/certificates")
        {
            Content = JsonContent.Create(new
            {
                name = "new-cert",
                secretName = "new-tls",
                issuerName = "letsencrypt-prod",
                issuerKind = "ClusterIssuer",
                dnsNames = new[] { "app.vela.test" },
                attachIngressName = "api-ing"
            })
        };
        upsertReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var upsertResp = await client.SendAsync(upsertReq);
        Assert.Equal(HttpStatusCode.OK, upsertResp.StatusCode);
        var upsertJson = await upsertResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(upsertJson.GetProperty("ingressAttached").GetBoolean());
        Assert.NotNull(_fakeKube.LastSavedIngressBody);
        Assert.Contains("cert-manager.io/cluster-issuer", _fakeKube.LastSavedIngressBody);
        Assert.Contains("new-tls", _fakeKube.LastSavedIngressBody);

        // 3. Graceful installed=false when CRDs return 404
        _fakeKube.CertManagerInstalled = false;
        var notInstalledStatus = await (await client.GetAsync("/api/v1/cert-manager/status?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(notInstalledStatus.GetProperty("installed").GetBoolean());
        var notInstalledCerts = await (await client.GetAsync("/api/v1/cert-manager/certificates?namespace=prod")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.False(notInstalledCerts.GetProperty("installed").GetBoolean());
        _fakeKube.CertManagerInstalled = true;
    }

    [Fact]
    public async Task CertManager_Ingress_Attach_Preserves_Existing_Rules_Metadata_And_Unions_Tls_Hosts()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        _fakeKube.CertManagerInstalled = true;
        _fakeKube.LastSavedIngressBody = null;
        _fakeKube.CustomIngressJson = JsonSerializer.Serialize(new
        {
            apiVersion = "networking.k8s.io/v1",
            kind = "Ingress",
            metadata = new
            {
                name = "api-ing",
                @namespace = "prod",
                resourceVersion = "61",
                labels = new Dictionary<string, string> { ["team"] = "core" },
                annotations = new Dictionary<string, string>
                {
                    ["nginx.ingress.kubernetes.io/proxy-body-size"] = "50m"
                }
            },
            spec = new
            {
                ingressClassName = "nginx",
                defaultBackend = new
                {
                    service = new { name = "fallback-svc", port = new { number = 80 } }
                },
                tls = new[]
                {
                    new { secretName = "shared-tls", hosts = new[] { "existing.vela.test", "api.vela.test" } }
                },
                rules = new[]
                {
                    new
                    {
                        host = "api.vela.test",
                        http = new
                        {
                            paths = new[]
                            {
                                new
                                {
                                    path = "/v2",
                                    pathType = "Exact",
                                    backend = new
                                    {
                                        service = new { name = "api-svc", port = new { number = 8080 } }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        });

        try
        {
            var req = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cert-manager/certificates")
            {
                Content = JsonContent.Create(new
                {
                    name = "shared-cert",
                    secretName = "shared-tls",
                    issuerName = "letsencrypt-prod",
                    issuerKind = "ClusterIssuer",
                    dnsNames = new[] { "api.vela.test", "new-customer.vela.test" },
                    attachIngressName = "api-ing",
                    ingressResourceVersion = "61",
                    addMissingRules = true,
                    backendServiceName = "web-svc",
                    backendServicePort = "80",
                    rulePath = "/",
                    rulePathType = "Prefix"
                })
            };
            req.Headers.Add("X-CSRF-TOKEN", csrf);
            var resp = await client.SendAsync(req);
            Assert.Equal(HttpStatusCode.OK, resp.StatusCode);

            var json = await resp.Content.ReadFromJsonAsync<JsonElement>();
            Assert.True(json.GetProperty("ingressAttached").GetBoolean());
            Assert.Equal(new[] { "new-customer.vela.test" },
                json.GetProperty("addedRuleHosts").EnumerateArray().Select(e => e.GetString()).ToArray());
            Assert.Equal(new[] { "api.vela.test" },
                json.GetProperty("preservedRuleHosts").EnumerateArray().Select(e => e.GetString()).ToArray());

            Assert.NotNull(_fakeKube.LastSavedIngressBody);
            var saved = JsonDocument.Parse(_fakeKube.LastSavedIngressBody!).RootElement;

            // Preserve labels, unrelated annotations, ingressClassName, and defaultBackend
            var meta = saved.GetProperty("metadata");
            Assert.Equal("core", meta.GetProperty("labels").GetProperty("team").GetString());
            var annotations = meta.GetProperty("annotations");
            Assert.Equal("50m", annotations.GetProperty("nginx.ingress.kubernetes.io/proxy-body-size").GetString());
            Assert.Equal("letsencrypt-prod", annotations.GetProperty("cert-manager.io/cluster-issuer").GetString());

            var spec = saved.GetProperty("spec");
            Assert.Equal("nginx", spec.GetProperty("ingressClassName").GetString());
            Assert.Equal("fallback-svc", spec.GetProperty("defaultBackend").GetProperty("service").GetProperty("name").GetString());

            // spec.tls hosts on shared-tls must be unioned (existing.vela.test must NOT be dropped)
            var tlsEntries = spec.GetProperty("tls").EnumerateArray().ToArray();
            Assert.Single(tlsEntries);
            var tlsHosts = tlsEntries[0].GetProperty("hosts").EnumerateArray().Select(h => h.GetString()).ToArray();
            Assert.Equal(new[] { "existing.vela.test", "api.vela.test", "new-customer.vela.test" }, tlsHosts);

            // spec.rules: existing rule untouched, new rule appended
            var rules = spec.GetProperty("rules").EnumerateArray().ToArray();
            Assert.Equal(2, rules.Length);

            Assert.Equal("api.vela.test", rules[0].GetProperty("host").GetString());
            var existingPath = rules[0].GetProperty("http").GetProperty("paths")[0];
            Assert.Equal("/v2", existingPath.GetProperty("path").GetString());
            Assert.Equal("Exact", existingPath.GetProperty("pathType").GetString());
            Assert.Equal("api-svc", existingPath.GetProperty("backend").GetProperty("service").GetProperty("name").GetString());
            Assert.Equal(8080, existingPath.GetProperty("backend").GetProperty("service").GetProperty("port").GetProperty("number").GetInt32());

            Assert.Equal("new-customer.vela.test", rules[1].GetProperty("host").GetString());
            var addedPath = rules[1].GetProperty("http").GetProperty("paths")[0];
            Assert.Equal("/", addedPath.GetProperty("path").GetString());
            Assert.Equal("Prefix", addedPath.GetProperty("pathType").GetString());
            Assert.Equal("web-svc", addedPath.GetProperty("backend").GetProperty("service").GetProperty("name").GetString());
            Assert.Equal(80, addedPath.GetProperty("backend").GetProperty("service").GetProperty("port").GetProperty("number").GetInt32());
        }
        finally
        {
            _fakeKube.CustomIngressJson = null;
            _fakeKube.LastSavedIngressBody = null;
        }
    }

    [Fact]
    public async Task CertManager_Ingress_Attach_Blocks_Conflicting_Tls_Host_Unless_Reassign_OptIn()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        _fakeKube.CertManagerInstalled = true;
        _fakeKube.LastSavedIngressBody = null;
        _fakeKube.CustomIngressJson = JsonSerializer.Serialize(new
        {
            apiVersion = "networking.k8s.io/v1",
            kind = "Ingress",
            metadata = new { name = "api-ing", @namespace = "prod", resourceVersion = "70" },
            spec = new
            {
                ingressClassName = "nginx",
                tls = new[]
                {
                    new { secretName = "other-tls", hosts = new[] { "keep-me.vela.test", "conflict.vela.test" } },
                    new { secretName = "solo-tls", hosts = new[] { "solo.vela.test" } }
                },
                rules = new[] { new { host = "keep-me.vela.test" } }
            }
        });

        try
        {
            var certCountBefore = _fakeKube.CertificateMutationCount;

            // 1. Blocked with 409 INGRESS_TLS_HOST_CONFLICT when reassignConflictingTlsHosts=false
            var blockedReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cert-manager/certificates")
            {
                Content = JsonContent.Create(new
                {
                    name = "conflict-cert",
                    secretName = "new-tls",
                    issuerName = "letsencrypt-prod",
                    issuerKind = "ClusterIssuer",
                    dnsNames = new[] { "conflict.vela.test", "solo.vela.test" },
                    attachIngressName = "api-ing",
                    ingressResourceVersion = "70",
                    reassignConflictingTlsHosts = false
                })
            };
            blockedReq.Headers.Add("X-CSRF-TOKEN", csrf);
            var blockedResp = await client.SendAsync(blockedReq);
            Assert.Equal(HttpStatusCode.Conflict, blockedResp.StatusCode);
            var blockedJson = await blockedResp.Content.ReadFromJsonAsync<JsonElement>();
            Assert.Equal("INGRESS_TLS_HOST_CONFLICT", blockedJson.GetProperty("errorCode").GetString());
            Assert.Contains("conflict.vela.test (currently using other-tls)",
                blockedJson.GetProperty("detail").GetString());
            Assert.Null(_fakeKube.LastSavedIngressBody);
            Assert.Equal(certCountBefore, _fakeKube.CertificateMutationCount);

            // 2. Cleanly moved when reassignConflictingTlsHosts=true (preserving keep-me.vela.test, removing empty solo-tls)
            var reassignReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cert-manager/certificates")
            {
                Content = JsonContent.Create(new
                {
                    name = "conflict-cert",
                    secretName = "new-tls",
                    issuerName = "letsencrypt-prod",
                    issuerKind = "ClusterIssuer",
                    dnsNames = new[] { "conflict.vela.test", "solo.vela.test" },
                    attachIngressName = "api-ing",
                    ingressResourceVersion = "70",
                    reassignConflictingTlsHosts = true
                })
            };
            reassignReq.Headers.Add("X-CSRF-TOKEN", csrf);
            var reassignResp = await client.SendAsync(reassignReq);
            Assert.Equal(HttpStatusCode.OK, reassignResp.StatusCode);

            Assert.NotNull(_fakeKube.LastSavedIngressBody);
            var saved = JsonDocument.Parse(_fakeKube.LastSavedIngressBody!).RootElement;
            var tlsEntries = saved.GetProperty("spec").GetProperty("tls").EnumerateArray().ToArray();

            // other-tls still exists with keep-me.vela.test; solo-tls removed (empty); new-tls added
            Assert.Equal(2, tlsEntries.Length);
            var otherTls = tlsEntries.Single(t => t.GetProperty("secretName").GetString() == "other-tls");
            Assert.Equal(new[] { "keep-me.vela.test" },
                otherTls.GetProperty("hosts").EnumerateArray().Select(h => h.GetString()).ToArray());

            var newTls = tlsEntries.Single(t => t.GetProperty("secretName").GetString() == "new-tls");
            Assert.Equal(new[] { "conflict.vela.test", "solo.vela.test" },
                newTls.GetProperty("hosts").EnumerateArray().Select(h => h.GetString()).ToArray());
        }
        finally
        {
            _fakeKube.CustomIngressJson = null;
            _fakeKube.LastSavedIngressBody = null;
        }
    }

    [Fact]
    public async Task CertManager_Ingress_Attach_Rejects_Stale_ResourceVersion_And_Invalid_Backend_Before_Mutating()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var csrf = await LoginAsync(client, "admin", "BootstrapTempPassword!123", "AdminStrong!123");

        _fakeKube.CertManagerInstalled = true;
        _fakeKube.LastSavedIngressBody = null;
        _fakeKube.CustomIngressJson = null; // Default api-ing has resourceVersion = "61"

        var certCountBefore = _fakeKube.CertificateMutationCount;

        // 1. Stale ingressResourceVersion -> 409 K8S_CONFLICT, nothing mutated
        var staleReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cert-manager/certificates")
        {
            Content = JsonContent.Create(new
            {
                name = "stale-cert",
                secretName = "stale-tls",
                issuerName = "letsencrypt-prod",
                issuerKind = "ClusterIssuer",
                dnsNames = new[] { "new.vela.test" },
                attachIngressName = "api-ing",
                ingressResourceVersion = "59"
            })
        };
        staleReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var staleResp = await client.SendAsync(staleReq);
        Assert.Equal(HttpStatusCode.Conflict, staleResp.StatusCode);
        var staleJson = await staleResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("K8S_CONFLICT", staleJson.GetProperty("errorCode").GetString());
        Assert.Null(_fakeKube.LastSavedIngressBody);
        Assert.Equal(certCountBefore, _fakeKube.CertificateMutationCount);

        // 2. addMissingRules=true without backendServiceName/Port -> 422 INVALID_INGRESS_BACKEND, nothing mutated
        var badBackendReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cert-manager/certificates")
        {
            Content = JsonContent.Create(new
            {
                name = "bad-backend-cert",
                secretName = "bad-backend-tls",
                issuerName = "letsencrypt-prod",
                issuerKind = "ClusterIssuer",
                dnsNames = new[] { "new.vela.test" },
                attachIngressName = "api-ing",
                ingressResourceVersion = "61",
                addMissingRules = true
            })
        };
        badBackendReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var badBackendResp = await client.SendAsync(badBackendReq);
        Assert.Equal(HttpStatusCode.UnprocessableEntity, badBackendResp.StatusCode);
        var badBackendJson = await badBackendResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("INVALID_INGRESS_BACKEND", badBackendJson.GetProperty("errorCode").GetString());
        Assert.Null(_fakeKube.LastSavedIngressBody);
        Assert.Equal(certCountBefore, _fakeKube.CertificateMutationCount);

        // 3. Named port ("http") works cleanly when addMissingRules=true
        var namedPortReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/namespaces/prod/cert-manager/certificates")
        {
            Content = JsonContent.Create(new
            {
                name = "named-port-cert",
                secretName = "named-port-tls",
                issuerName = "prod-issuer",
                issuerKind = "Issuer",
                dnsNames = new[] { "named.vela.test" },
                attachIngressName = "api-ing",
                ingressResourceVersion = "61",
                addMissingRules = true,
                backendServiceName = "web-svc",
                backendServicePort = "http"
            })
        };
        namedPortReq.Headers.Add("X-CSRF-TOKEN", csrf);
        var namedPortResp = await client.SendAsync(namedPortReq);
        Assert.Equal(HttpStatusCode.OK, namedPortResp.StatusCode);
        Assert.NotNull(_fakeKube.LastSavedIngressBody);
        var saved = JsonDocument.Parse(_fakeKube.LastSavedIngressBody!).RootElement;
        Assert.Equal("prod-issuer", saved.GetProperty("metadata").GetProperty("annotations").GetProperty("cert-manager.io/issuer").GetString());
        var addedRule = saved.GetProperty("spec").GetProperty("rules").EnumerateArray().Last();
        Assert.Equal("named.vela.test", addedRule.GetProperty("host").GetString());
        Assert.Equal("http", addedRule.GetProperty("http").GetProperty("paths")[0].GetProperty("backend").GetProperty("service").GetProperty("port").GetProperty("name").GetString());
    }

    private static (string CertPem, string KeyPem, string PfxBase64) CreateEphemeralCertWithSanAndPfx(string pfxPassword)
    {
        using var rsa = RSA.Create(2048);
        var req = new CertificateRequest("CN=vela.test", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        var sanBuilder = new SubjectAlternativeNameBuilder();
        sanBuilder.AddDnsName("vela.test");
        sanBuilder.AddDnsName("*.vela.test");
        req.CertificateExtensions.Add(sanBuilder.Build());
        using var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(30));
        var certPem = cert.ExportCertificatePem();
        var keyPem = rsa.ExportPkcs8PrivateKeyPem();
        var pfxBytes = cert.Export(X509ContentType.Pfx, pfxPassword);
        return (certPem, keyPem, Convert.ToBase64String(pfxBytes));
    }

    private static (string CertPem, string KeyPem) CreateEphemeralSelfSignedCert()
    {
        using var rsa = RSA.Create(2048);
        var req = new CertificateRequest("CN=vela.test", rsa, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-1), DateTimeOffset.UtcNow.AddDays(30));
        var certPem = cert.ExportCertificatePem();
        var keyPem = rsa.ExportPkcs8PrivateKeyPem();
        return (certPem, keyPem);
    }

    private static async Task<string> LoginAsync(HttpClient client, string username, string password, string? newPassword)
    {
        var loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password });
        Assert.Equal(HttpStatusCode.OK, loginResp.StatusCode);
        var loginJson = await loginResp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = loginJson.GetProperty("csrfToken").GetString()!;

        if (newPassword is not null && loginJson.GetProperty("mustChangePassword").GetBoolean())
        {
            var cpReq = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
            {
                Content = JsonContent.Create(new { currentPassword = password, newPassword })
            };
            cpReq.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(cpReq)).StatusCode);
        }

        return csrf;
    }

    private sealed class M4TestFactory : WebApplicationFactory<Program>
    {
        private readonly SqliteConnection _connection;
        private readonly string _kubeconfigPath;

        public M4TestFactory(string kubeconfigPath)
        {
            _kubeconfigPath = kubeconfigPath;
            _connection = new SqliteConnection("Data Source=:memory:");
            _connection.Open();

            Environment.SetEnvironmentVariable("VELA_DB_PROVIDER", "postgres");
            Environment.SetEnvironmentVariable("VELA_DB_CONNECTION", "Host=localhost;Database=vela_test;Username=vela;Password=vela");
            Environment.SetEnvironmentVariable("VELA_DEV_AUTO_MIGRATE", "false");
            Environment.SetEnvironmentVariable("VELA_BOOTSTRAP_ADMIN_USER", "admin");
            Environment.SetEnvironmentVariable("VELA_BOOTSTRAP_ADMIN_PASSWORD", "BootstrapTempPassword!123");
            Environment.SetEnvironmentVariable("VELA_COOKIE_SECURE", "false");
            Environment.SetEnvironmentVariable("VELA_KUBECONFIG", _kubeconfigPath);
        }

        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.UseEnvironment("Development");

            builder.ConfigureServices(services =>
            {
                var toRemove = services.Where(d =>
                    d.ServiceType == typeof(VelaDbContext) ||
                    d.ServiceType == typeof(PostgresVelaDbContext) ||
                    d.ServiceType == typeof(DbContextOptions<PostgresVelaDbContext>) ||
                    (d.ServiceType.IsGenericType && d.ServiceType.GetGenericArguments().Contains(typeof(PostgresVelaDbContext)))).ToList();
                foreach (var d in toRemove)
                {
                    services.Remove(d);
                }

                services.AddDbContext<VelaDbContext>(o => o.UseSqlite(_connection));

                services.PostConfigure<VelaOptions>(opts =>
                {
                    opts.DevAutoMigrate = false;
                });

                using var sp = services.BuildServiceProvider();
                using var scope = sp.CreateScope();
                var db = scope.ServiceProvider.GetRequiredService<VelaDbContext>();
                db.Database.EnsureCreated();
            });
        }

        protected override void Dispose(bool disposing)
        {
            base.Dispose(disposing);
            if (disposing)
            {
                Environment.SetEnvironmentVariable("VELA_KUBECONFIG", null);
                _connection.Dispose();
            }
        }
    }
}
