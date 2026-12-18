import * as React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/api/queryClient";
import { useTranslation } from "react-i18next";
import { registerApiAuthHandlers } from "@/api/http";
import { isMockMode, velaApi } from "@/api/client";
import { useAppStore } from "@/store/useAppStore";
import { AppShell } from "@/components/layout/AppShell";
import { ChangePasswordPage, LoginPage } from "@/pages/AuthPages";
import { OverviewPage } from "@/pages/OverviewPage";
import { EventsPage, NodeDetailPage, NodesPage } from "@/pages/ClusterPages";
import { NamespaceDetailPage, NamespacesPage } from "@/pages/NamespacesPage";
import { DeploymentDetailPage, DeploymentsPage, PodDetailPage, PodsPage } from "@/pages/WorkloadPages";
import {
  DaemonSetDetailPage,
  DaemonSetsPage,
  ReplicaSetsPage,
  StatefulSetDetailPage,
  StatefulSetsPage
} from "@/pages/WorkloadControllersPage";
import { CronJobDetailPage, CronJobsPage, JobDetailPage, JobsPage } from "@/pages/JobsPages";
import { IngressDetailPage, IngressesPage, ServiceDetailPage, ServicesPage } from "@/pages/NetworkPages";
import {
  EndpointSliceDetailPage,
  EndpointSlicesPage,
  EndpointsDetailPage,
  EndpointsPage,
  IngressClassDetailPage,
  IngressClassesPage,
  NetworkPoliciesPage,
  NetworkPolicyDetailPage
} from "@/pages/NetworkExtensionsPage";
import {
  PvDetailPage,
  PvcDetailPage,
  PvcsPage,
  PvsPage,
  StorageClassDetailPage,
  StorageClassesPage
} from "@/pages/StoragePages";
import { ConfigDetailPage, ConfigMapsPage, SecretsPage } from "@/pages/ConfigPages";
import {
  HpaDetailPage,
  HpasPage,
  LimitRangeDetailPage,
  LimitRangesPage,
  PdbDetailPage,
  PdbsPage,
  ResourceQuotaDetailPage,
  ResourceQuotasPage
} from "@/pages/PolicyScalingPage";
import {
  ClusterRoleBindingDetailPage,
  ClusterRoleBindingsPage,
  ClusterRoleDetailPage,
  ClusterRolesPage,
  RoleBindingDetailPage,
  RoleBindingsPage,
  RoleDetailPage,
  RolesPage,
  ServiceAccountDetailPage,
  ServiceAccountsPage
} from "@/pages/RbacPages";
import {
  LeaseDetailPage,
  LeasesPage,
  PriorityClassDetailPage,
  PriorityClassesPage
} from "@/pages/ClusterExtPages";
import {
  CrdDetailPage,
  CrdsPage,
  CustomResourceDetailPage,
  CustomResourcesPage
} from "@/pages/CrdPages";
import { AuditPage, UsersPage } from "@/pages/GovernancePages";
import { MyPermissionsPage } from "@/pages/MyPermissionsPage";
import { ComponentsPage } from "@/pages/ComponentsPage";

function AuthBootstrap({ children }: { children: React.ReactNode }) {
  const { t } = useTranslation();
  const { sessionChecked, applyAuthProfile, clearSession, addToast, setBannerMode, loggedIn, mustChangePwd } = useAppStore();

  React.useEffect(() => {
    registerApiAuthHandlers({
      onUnauthorized: () => {
        const ret = `${window.location.pathname}${window.location.search}`;
        clearSession(ret === "/login" ? "/" : ret);
        addToast(t("errors.SESSION_EXPIRED"), undefined, "err");
      },
      onMustChangePassword: () => {
        useAppStore.setState({ mustChangePwd: true });
      }
    });

    if (isMockMode()) return;
    velaApi
      .getMe()
      .then((profile) => applyAuthProfile(profile))
      .catch(() => clearSession());
  }, []);

  // Idle warning banner after 15m inactivity (demo-safe timer)
  React.useEffect(() => {
    if (!loggedIn || mustChangePwd) return;
    let timer = window.setTimeout(() => setBannerMode("session"), 15 * 60 * 1000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setBannerMode("session"), 15 * 60 * 1000);
    };
    window.addEventListener("mousemove", reset, { passive: true });
    window.addEventListener("keydown", reset);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("mousemove", reset);
      window.removeEventListener("keydown", reset);
    };
  }, [loggedIn, mustChangePwd, setBannerMode]);

  if (!sessionChecked) {
    return (
      <div className="h-[100dvh] grid place-items-center bg-[var(--bg)] text-[var(--fg-muted)]">
        <div className="aurora-bg" />
        <span className="mono text-[13px]">Checking session...</span>
      </div>
    );
  }

  return <>{children}</>;
}

export function App() {
  const loggedIn = useAppStore((s) => s.loggedIn);
  const mustChangePwd = useAppStore((s) => s.mustChangePwd);

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <AuthBootstrap>
          {!loggedIn ? (
            <LoginPage />
          ) : mustChangePwd ? (
            <ChangePasswordPage />
          ) : (
            <Routes>
              <Route element={<AppShell />}>
                <Route path="/" element={<OverviewPage />} />
                <Route path="/nodes" element={<NodesPage />} />
                <Route path="/nodes/:name" element={<NodeDetailPage />} />
                <Route path="/namespaces" element={<NamespacesPage />} />
                <Route path="/namespaces/:name" element={<NamespaceDetailPage />} />
                <Route path="/events" element={<EventsPage />} />
                <Route path="/deployments" element={<DeploymentsPage />} />
                <Route path="/deployments/:ns/:name" element={<DeploymentDetailPage />} />
                <Route path="/deployments/:name" element={<DeploymentDetailPage />} />
                <Route path="/pods" element={<PodsPage />} />
                <Route path="/pods/:ns/:name" element={<PodDetailPage />} />
                <Route path="/pods/:name" element={<PodDetailPage />} />
                <Route path="/statefulsets" element={<StatefulSetsPage />} />
                <Route path="/statefulsets/:ns/:name" element={<StatefulSetDetailPage />} />
                <Route path="/statefulsets/:name" element={<StatefulSetDetailPage />} />
                <Route path="/daemonsets" element={<DaemonSetsPage />} />
                <Route path="/daemonsets/:ns/:name" element={<DaemonSetDetailPage />} />
                <Route path="/daemonsets/:name" element={<DaemonSetDetailPage />} />
                <Route path="/replicasets" element={<ReplicaSetsPage />} />
                <Route path="/jobs" element={<JobsPage />} />
                <Route path="/jobs/:ns/:name" element={<JobDetailPage />} />
                <Route path="/jobs/:name" element={<JobDetailPage />} />
                <Route path="/cronjobs" element={<CronJobsPage />} />
                <Route path="/cronjobs/:ns/:name" element={<CronJobDetailPage />} />
                <Route path="/cronjobs/:name" element={<CronJobDetailPage />} />
                <Route path="/services" element={<ServicesPage />} />
                <Route path="/services/:ns/:name" element={<ServiceDetailPage />} />
                <Route path="/services/:name" element={<ServiceDetailPage />} />
                <Route path="/ingresses" element={<IngressesPage />} />
                <Route path="/ingresses/:ns/:name" element={<IngressDetailPage />} />
                <Route path="/ingresses/:name" element={<IngressDetailPage />} />
                <Route path="/endpoints" element={<EndpointsPage />} />
                <Route path="/endpoints/:ns/:name" element={<EndpointsDetailPage />} />
                <Route path="/endpoints/:name" element={<EndpointsDetailPage />} />
                <Route path="/endpointslices" element={<EndpointSlicesPage />} />
                <Route path="/endpointslices/:ns/:name" element={<EndpointSliceDetailPage />} />
                <Route path="/endpointslices/:name" element={<EndpointSliceDetailPage />} />
                <Route path="/networkpolicies" element={<NetworkPoliciesPage />} />
                <Route path="/networkpolicies/:ns/:name" element={<NetworkPolicyDetailPage />} />
                <Route path="/networkpolicies/:name" element={<NetworkPolicyDetailPage />} />
                <Route path="/ingressclasses" element={<IngressClassesPage />} />
                <Route path="/ingressclasses/:name" element={<IngressClassDetailPage />} />
                <Route path="/pvcs" element={<PvcsPage />} />
                <Route path="/pvcs/:ns/:name" element={<PvcDetailPage />} />
                <Route path="/pvcs/:name" element={<PvcDetailPage />} />
                <Route path="/pvs" element={<PvsPage />} />
                <Route path="/pvs/:name" element={<PvDetailPage />} />
                <Route path="/storageclasses" element={<StorageClassesPage />} />
                <Route path="/storageclasses/:name" element={<StorageClassDetailPage />} />
                <Route path="/configmaps" element={<ConfigMapsPage />} />
                <Route path="/configmaps/:ns/:name" element={<ConfigDetailPage isSecret={false} />} />
                <Route path="/configmaps/:name" element={<ConfigDetailPage isSecret={false} />} />
                <Route path="/secrets" element={<SecretsPage />} />
                <Route path="/secrets/:ns/:name" element={<ConfigDetailPage isSecret />} />
                <Route path="/secrets/:name" element={<ConfigDetailPage isSecret />} />
                <Route path="/hpas" element={<HpasPage />} />
                <Route path="/hpas/:ns/:name" element={<HpaDetailPage />} />
                <Route path="/hpas/:name" element={<HpaDetailPage />} />
                <Route path="/pdbs" element={<PdbsPage />} />
                <Route path="/pdbs/:ns/:name" element={<PdbDetailPage />} />
                <Route path="/pdbs/:name" element={<PdbDetailPage />} />
                <Route path="/resourcequotas" element={<ResourceQuotasPage />} />
                <Route path="/resourcequotas/:ns/:name" element={<ResourceQuotaDetailPage />} />
                <Route path="/resourcequotas/:name" element={<ResourceQuotaDetailPage />} />
                <Route path="/limitranges" element={<LimitRangesPage />} />
                <Route path="/limitranges/:ns/:name" element={<LimitRangeDetailPage />} />
                <Route path="/limitranges/:name" element={<LimitRangeDetailPage />} />
                <Route path="/serviceaccounts" element={<ServiceAccountsPage />} />
                <Route path="/serviceaccounts/:ns/:name" element={<ServiceAccountDetailPage />} />
                <Route path="/serviceaccounts/:name" element={<ServiceAccountDetailPage />} />
                <Route path="/roles" element={<RolesPage />} />
                <Route path="/roles/:ns/:name" element={<RoleDetailPage />} />
                <Route path="/roles/:name" element={<RoleDetailPage />} />
                <Route path="/rolebindings" element={<RoleBindingsPage />} />
                <Route path="/rolebindings/:ns/:name" element={<RoleBindingDetailPage />} />
                <Route path="/rolebindings/:name" element={<RoleBindingDetailPage />} />
                <Route path="/clusterroles" element={<ClusterRolesPage />} />
                <Route path="/clusterroles/:name" element={<ClusterRoleDetailPage />} />
                <Route path="/clusterrolebindings" element={<ClusterRoleBindingsPage />} />
                <Route path="/clusterrolebindings/:name" element={<ClusterRoleBindingDetailPage />} />
                <Route path="/priorityclasses" element={<PriorityClassesPage />} />
                <Route path="/priorityclasses/:name" element={<PriorityClassDetailPage />} />
                <Route path="/leases" element={<LeasesPage />} />
                <Route path="/leases/:ns/:name" element={<LeaseDetailPage />} />
                <Route path="/leases/:name" element={<LeaseDetailPage />} />
                <Route path="/crds" element={<CrdsPage />} />
                <Route path="/crds/:name" element={<CrdDetailPage />} />
                <Route path="/crds/:group/:version/:plural" element={<CustomResourcesPage />} />
                <Route path="/crds/:group/:version/:plural/:name" element={<CustomResourceDetailPage />} />
                <Route path="/my-permissions" element={<MyPermissionsPage />} />
                <Route path="/audit" element={<AuditPage />} />
                <Route path="/users" element={<UsersPage />} />
                {isMockMode() && <Route path="/components" element={<ComponentsPage />} />}
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          )}
        </AuthBootstrap>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
export default App;
