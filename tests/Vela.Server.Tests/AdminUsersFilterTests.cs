using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc.Testing;

namespace Vela.Server.Tests;

public sealed class AdminUsersFilterTests : IClassFixture<AuthIntegrationTests.VelaTestFactory>
{
    private readonly AuthIntegrationTests.VelaTestFactory _factory;

    public AdminUsersFilterTests(AuthIntegrationTests.VelaTestFactory factory)
    {
        _factory = factory;
    }

    [Fact]
    public async Task ListUsers_Supports_Role_And_Status_Server_Side_Filters()
    {
        using var client = _factory.CreateClient(new WebApplicationFactoryClientOptions { HandleCookies = true });
        var loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "BootstrapTempPassword!123" });
        if (loginResp.StatusCode == HttpStatusCode.Unauthorized)
        {
            loginResp = await client.PostAsJsonAsync("/api/v1/auth/login", new { username = "admin", password = "AdminStrongPass!999" });
        }
        Assert.Equal(HttpStatusCode.OK, loginResp.StatusCode);
        var loginJson = await loginResp.Content.ReadFromJsonAsync<JsonElement>();
        var csrf = loginJson.GetProperty("csrfToken").GetString()!;

        if (loginJson.GetProperty("mustChangePassword").GetBoolean())
        {
            using var chg = new HttpRequestMessage(HttpMethod.Post, "/api/v1/auth/change-password")
            {
                Content = JsonContent.Create(new { currentPassword = "BootstrapTempPassword!123", newPassword = "AdminStrongPass!999" })
            };
            chg.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(chg)).StatusCode);
        }

        // Create an active user and a disabled user
        using var createActive = new HttpRequestMessage(HttpMethod.Post, "/api/v1/admin/users")
        {
            Content = JsonContent.Create(new
            {
                username = "bob_active",
                displayName = "Bob Active",
                password = "BobStrongPass!123",
                velaRole = "vela-user",
                mustChangePassword = false
            })
        };
        createActive.Headers.Add("X-CSRF-TOKEN", csrf);
        var bobResp = await client.SendAsync(createActive);
        Assert.Equal(HttpStatusCode.Created, bobResp.StatusCode);
        var bobId = (await bobResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        using var createDisabled = new HttpRequestMessage(HttpMethod.Post, "/api/v1/admin/users")
        {
            Content = JsonContent.Create(new
            {
                username = "carol_disabled",
                displayName = "Carol Disabled",
                password = "CarolStrongPass!123",
                velaRole = "vela-user",
                mustChangePassword = false
            })
        };
        createDisabled.Headers.Add("X-CSRF-TOKEN", csrf);
        var carolResp = await client.SendAsync(createDisabled);
        Assert.Equal(HttpStatusCode.Created, carolResp.StatusCode);
        var carolId = (await carolResp.Content.ReadFromJsonAsync<JsonElement>()).GetProperty("id").GetGuid();

        using var disableCarol = new HttpRequestMessage(HttpMethod.Patch, $"/api/v1/admin/users/{carolId}")
        {
            Content = JsonContent.Create(new { isActive = false })
        };
        disableCarol.Headers.Add("X-CSRF-TOKEN", csrf);
        Assert.Equal(HttpStatusCode.OK, (await client.SendAsync(disableCarol)).StatusCode);

        // Filter by role=vela-admin
        var admins = await (await client.GetAsync("/api/v1/admin/users?role=vela-admin")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.All(admins.GetProperty("items").EnumerateArray(), u => Assert.Equal("vela-admin", u.GetProperty("velaRole").GetString()));

        // Filter by role=vela-user & status=disabled
        var disabledUsers = await (await client.GetAsync("/api/v1/admin/users?role=vela-user&status=disabled")).Content.ReadFromJsonAsync<JsonElement>();
        var disabledItems = disabledUsers.GetProperty("items").EnumerateArray().ToList();
        Assert.Contains(disabledItems, u => u.GetProperty("username").GetString() == "carol_disabled");
        Assert.DoesNotContain(disabledItems, u => u.GetProperty("username").GetString() == "bob_active");

        // Filter by status=active
        var activeUsers = await (await client.GetAsync("/api/v1/admin/users?role=vela-user&status=active")).Content.ReadFromJsonAsync<JsonElement>();
        var activeItems = activeUsers.GetProperty("items").EnumerateArray().ToList();
        Assert.Contains(activeItems, u => u.GetProperty("username").GetString() == "bob_active");
        Assert.DoesNotContain(activeItems, u => u.GetProperty("username").GetString() == "carol_disabled");

        // Cleanup
        foreach (var id in new[] { bobId, carolId })
        {
            using var del = new HttpRequestMessage(HttpMethod.Delete, $"/api/v1/admin/users/{id}");
            del.Headers.Add("X-CSRF-TOKEN", csrf);
            Assert.Equal(HttpStatusCode.NoContent, (await client.SendAsync(del)).StatusCode);
        }
    }
}
