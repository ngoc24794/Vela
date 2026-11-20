using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Vela.Server.Tests;

public sealed class M1ApiIntegrationTests : IClassFixture<AuthIntegrationTests.VelaTestFactory>
{
    private readonly AuthIntegrationTests.VelaTestFactory _factory;

    public M1ApiIntegrationTests(AuthIntegrationTests.VelaTestFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task Admin_Groups_Users_Sessions_And_Audit_Scoping_Work_End_To_End()
    {
        using var adminClient = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var adminCsrf = await LoginAndRotateBootstrapAsync(adminClient, "admin", "BootstrapTempPassword!123", "AdminStrongPass!999");

        // 1. Block system:* k8sGroup
        var sysGroupResp = await PostWithCsrfAsync(adminClient, "/api/v1/admin/groups", adminCsrf, new
        {
            name = "bad-group",
            k8sGroup = "system:masters",
            description = "Should be blocked"
        });
        Assert.Equal(HttpStatusCode.BadRequest, sysGroupResp.StatusCode);
        var sysProblem = await sysGroupResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("FORBIDDEN_K8S_GROUP", sysProblem.GetProperty("errorCode").GetString());

        // 2. Create valid group
        var groupResp = await PostWithCsrfAsync(adminClient, "/api/v1/admin/groups", adminCsrf, new
        {
            name = "devs",
            k8sGroup = "vela:developer",
            description = "Dev team"
        });
        Assert.Equal(HttpStatusCode.Created, groupResp.StatusCode);
        var groupJson = await groupResp.Content.ReadFromJsonAsync<JsonElement>();
        var groupId = groupJson.GetProperty("id").GetGuid();

        // 3. Create vela-user
        var userResp = await PostWithCsrfAsync(adminClient, "/api/v1/admin/users", adminCsrf, new
        {
            username = "alice",
            displayName = "Alice Dev",
            password = "AliceTempPassword!123",
            velaRole = "vela-user",
            groupIds = new[] { groupId },
            mustChangePassword = true
        });
        Assert.Equal(HttpStatusCode.Created, userResp.StatusCode);
        var userJson = await userResp.Content.ReadFromJsonAsync<JsonElement>();
        var aliceId = userJson.GetProperty("id").GetGuid();

        // 4. Login as alice, rotate password, check sessions
        using var aliceClient = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var aliceCsrf = await LoginAndRotateBootstrapAsync(aliceClient, "alice", "AliceTempPassword!123", "AliceNewStrong!456");

        var sessionsResp = await aliceClient.GetAsync("/api/v1/auth/sessions");
        Assert.Equal(HttpStatusCode.OK, sessionsResp.StatusCode);
        var sessionsJson = await sessionsResp.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(sessionsJson.GetProperty("items").GetArrayLength() >= 1);

        // 5. vela-user is blocked from /api/v1/admin/users
        var forbiddenAdmin = await aliceClient.GetAsync("/api/v1/admin/users");
        Assert.Equal(HttpStatusCode.Forbidden, forbiddenAdmin.StatusCode);

        // 6. vela-user audit scoping: sees own entries, blocked when querying actor=admin
        var ownAudit = await aliceClient.GetAsync("/api/v1/audit");
        Assert.Equal(HttpStatusCode.OK, ownAudit.StatusCode);
        var ownAuditJson = await ownAudit.Content.ReadFromJsonAsync<JsonElement>();
        foreach (var item in ownAuditJson.GetProperty("items").EnumerateArray())
        {
            Assert.Equal("alice", item.GetProperty("actorUsername").GetString());
        }

        var otherAudit = await aliceClient.GetAsync("/api/v1/audit?actor=admin");
        Assert.Equal(HttpStatusCode.Forbidden, otherAudit.StatusCode);

        // 7. vela-admin sees all audit entries and can export CSV
        var allAudit = await adminClient.GetAsync("/api/v1/audit?pageSize=50");
        Assert.Equal(HttpStatusCode.OK, allAudit.StatusCode);
        var allAuditJson = await allAudit.Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(allAuditJson.GetProperty("totalCount").GetInt32() >= 4);

        var csvResp = await adminClient.GetAsync("/api/v1/audit/export?format=csv");
        Assert.Equal(HttpStatusCode.OK, csvResp.StatusCode);
        var csvText = await csvResp.Content.ReadAsStringAsync();
        Assert.Contains("actorUsername,actorGroups,action", csvText);

        // 8. Admin disables alice -> alice's session is immediately revoked
        using var patchReq = new HttpRequestMessage(HttpMethod.Patch, $"/api/v1/admin/users/{aliceId}")
        {
            Content = JsonContent.Create(new { isActive = false })
        };
        patchReq.Headers.Add("X-CSRF-TOKEN", adminCsrf);
        var patchResp = await adminClient.SendAsync(patchReq);
        Assert.Equal(HttpStatusCode.OK, patchResp.StatusCode);

        var aliceAfterDisable = await aliceClient.GetAsync("/api/v1/auth/me");
        Assert.Equal(HttpStatusCode.Unauthorized, aliceAfterDisable.StatusCode);

        // Cleanup alice & group
        using var delUserReq = new HttpRequestMessage(HttpMethod.Delete, $"/api/v1/admin/users/{aliceId}");
        delUserReq.Headers.Add("X-CSRF-TOKEN", adminCsrf);
        Assert.Equal(HttpStatusCode.NoContent, (await adminClient.SendAsync(delUserReq)).StatusCode);

        using var delGroupReq = new HttpRequestMessage(HttpMethod.Delete, $"/api/v1/admin/groups/{groupId}");
        delGroupReq.Headers.Add("X-CSRF-TOKEN", adminCsrf);
        Assert.Equal(HttpStatusCode.NoContent, (await adminClient.SendAsync(delGroupReq)).StatusCode);
    }

    private static async Task<string> LoginAndRotateBootstrapAsync(
        HttpClient client,
        string username,
        string initialPassword,
        string newPassword)
    {
        var loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password = initialPassword });
        if (loginResp.StatusCode == HttpStatusCode.Unauthorized && username == "admin")
        {
            // Already rotated by another test in the same fixture
            loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username, password = newPassword });
        }

        Assert.Equal(HttpStatusCode.OK, loginResp.StatusCode);
        var loginJson = await loginResp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = loginJson.GetProperty("csrfToken").GetString()!;

        if (loginJson.GetProperty("mustChangePassword").GetBoolean())
        {
            var chgResp = await PostWithCsrfAsync(client, "/api/v1/auth/change-password", csrf, new
            {
                currentPassword = initialPassword,
                newPassword
            });
            Assert.Equal(HttpStatusCode.OK, chgResp.StatusCode);
        }

        return csrf;
    }

    private static async Task<HttpResponseMessage> PostWithCsrfAsync(HttpClient client, string url, string csrf, object body)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, url)
        {
            Content = JsonContent.Create(body)
        };
        req.Headers.Add("X-CSRF-TOKEN", csrf);
        return await client.SendAsync(req);
    }
}
