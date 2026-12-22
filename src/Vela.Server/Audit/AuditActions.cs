namespace Vela.Server.Audit;

public static class AuditActions
{
    public const string Login = "login";
    public const string LoginFailed = "login_failed";
    public const string Logout = "logout";
    public const string PasswordChange = "password_change";
    public const string PasswordReset = "password_reset";
    public const string SessionRevoke = "session_revoke";

    public const string UserCreate = "user_create";
    public const string UserUpdate = "user_update";
    public const string UserDelete = "user_delete";
    public const string GroupCreate = "group_create";
    public const string GroupUpdate = "group_update";
    public const string GroupDelete = "group_delete";
    public const string ReadDenied = "read_denied";

    // Placeholders for M3/M4 Kubernetes & Secret operations
    public const string SecretReveal = "secret_reveal";
    public const string ConfigMapCreate = "configmap_create";
    public const string ConfigMapUpdate = "configmap_update";
    public const string SecretCreate = "secret_create";
    public const string SecretUpdate = "secret_update";
    public const string SecretTlsRenew = "secret_tls_renew";
    public const string CertManagerCertificateUpsert = "cert_manager_certificate_upsert";
    public const string Scale = "scale";
    public const string Restart = "restart";
    public const string Rollback = "rollback";
    public const string YamlApply = "yaml_apply";
    public const string YamlCreate = "yaml_create";
    public const string CronJobTrigger = "cronjob_trigger";
    public const string CronJobSuspend = "cronjob_suspend";
    public const string JobRerun = "job_rerun";
    public const string Delete = "delete";
    public const string ExecStart = "exec_start";
    public const string ExecEnd = "exec_end";

    public const string RbacCreate = "rbac_create";
    public const string RbacUpdate = "rbac_update";
    public const string RbacGrant = "rbac_grant";
}
