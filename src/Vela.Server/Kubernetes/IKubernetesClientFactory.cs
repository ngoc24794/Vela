using System.Net.WebSockets;
using k8s;
using Vela.Server.Auth;

namespace Vela.Server.Kubernetes;

public interface IKubernetesClientFactory
{
    IKubernetes CreateForUser(VelaUserContext user);
    Task<HttpResponseMessage> OpenWatchStreamAsync(VelaUserContext user, string pathAndQuery, CancellationToken cancellationToken);
    Task<WebSocket> OpenExecWebSocketAsync(VelaUserContext user, string pathAndQuery, CancellationToken cancellationToken);
}
