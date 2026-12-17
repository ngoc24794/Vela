using System.Text.Json;
using System.Text.Json.Nodes;
using k8s.Models;

namespace Vela.Server.Kubernetes.CustomResources;

public static class CustomResourceMappers
{
    public static object MapCrdSummary(V1CustomResourceDefinition crd)
    {
        var versions = crd.Spec?.Versions ?? [];
        var servedVersions = versions.Where(v => v.Served).Select(v => v.Name).ToArray();
        var storageVersion = versions.FirstOrDefault(v => v.Storage)?.Name;
        var established = (crd.Status?.Conditions ?? []).Any(c =>
            string.Equals(c.Type, "Established", StringComparison.Ordinal) &&
            string.Equals(c.Status, "True", StringComparison.OrdinalIgnoreCase));

        return new
        {
            name = crd.Metadata?.Name ?? string.Empty,
            uid = crd.Metadata?.Uid,
            resourceVersion = crd.Metadata?.ResourceVersion,
            creationTimestamp = crd.Metadata?.CreationTimestamp,
            group = crd.Spec?.Group ?? string.Empty,
            scope = crd.Spec?.Scope ?? "Namespaced",
            kind = crd.Spec?.Names?.Kind ?? string.Empty,
            plural = crd.Spec?.Names?.Plural ?? string.Empty,
            singular = crd.Spec?.Names?.Singular,
            shortNames = crd.Spec?.Names?.ShortNames ?? [],
            servedVersions,
            storageVersion,
            established,
            labels = crd.Metadata?.Labels ?? new Dictionary<string, string>()
        };
    }

    public static object MapCrdDetail(V1CustomResourceDefinition crd)
    {
        var versions = crd.Spec?.Versions ?? [];
        var servedVersions = versions.Where(v => v.Served).Select(v => v.Name).ToArray();
        var storageVersion = versions.FirstOrDefault(v => v.Storage)?.Name;
        var established = (crd.Status?.Conditions ?? []).Any(c =>
            string.Equals(c.Type, "Established", StringComparison.Ordinal) &&
            string.Equals(c.Status, "True", StringComparison.OrdinalIgnoreCase));

        return new
        {
            name = crd.Metadata?.Name ?? string.Empty,
            uid = crd.Metadata?.Uid,
            resourceVersion = crd.Metadata?.ResourceVersion,
            creationTimestamp = crd.Metadata?.CreationTimestamp,
            group = crd.Spec?.Group ?? string.Empty,
            scope = crd.Spec?.Scope ?? "Namespaced",
            kind = crd.Spec?.Names?.Kind ?? string.Empty,
            plural = crd.Spec?.Names?.Plural ?? string.Empty,
            singular = crd.Spec?.Names?.Singular,
            shortNames = crd.Spec?.Names?.ShortNames ?? [],
            servedVersions,
            storageVersion,
            versions = versions.Select(v => new
            {
                name = v.Name,
                served = v.Served,
                storage = v.Storage,
                deprecated = v.Deprecated ?? false,
                additionalPrinterColumns = (v.AdditionalPrinterColumns ?? []).Select(col => new
                {
                    name = col.Name,
                    type = col.Type,
                    jsonPath = col.JsonPath,
                    description = col.Description
                }).ToArray()
            }).ToArray(),
            established,
            conditions = (crd.Status?.Conditions ?? []).Select(c => new
            {
                type = c.Type,
                status = c.Status,
                reason = c.Reason,
                message = c.Message,
                lastTransitionTime = c.LastTransitionTime
            }).ToArray(),
            labels = crd.Metadata?.Labels ?? new Dictionary<string, string>(),
            annotations = crd.Metadata?.Annotations ?? new Dictionary<string, string>()
        };
    }

    public static object MapCustomResourceSummary(JsonElement item)
    {
        var meta = item.TryGetProperty("metadata", out var m) && m.ValueKind == JsonValueKind.Object ? m : default;
        var name = GetStr(meta, "name") ?? string.Empty;
        var ns = GetStr(meta, "namespace");
        var uid = GetStr(meta, "uid");
        var rv = GetStr(meta, "resourceVersion");
        var created = GetStr(meta, "creationTimestamp");
        var kind = GetStr(item, "kind") ?? string.Empty;
        var apiVersion = GetStr(item, "apiVersion") ?? string.Empty;
        var labels = ReadStringMap(meta, "labels");
        var statusSummary = ExtractStatusSummary(item);

        var rawNode = JsonNode.Parse(item.GetRawText()) as JsonObject ?? new JsonObject();
        if (rawNode["metadata"] is JsonObject rawMeta)
        {
            rawMeta.Remove("managedFields");
        }

        return new
        {
            name,
            @namespace = ns,
            uid,
            resourceVersion = rv,
            creationTimestamp = created,
            kind,
            apiVersion,
            labels,
            statusSummary,
            raw = rawNode
        };
    }

    public static object MapCustomResourceDetail(JsonElement item)
    {
        var meta = item.TryGetProperty("metadata", out var m) && m.ValueKind == JsonValueKind.Object ? m : default;
        var name = GetStr(meta, "name") ?? string.Empty;
        var ns = GetStr(meta, "namespace");
        var uid = GetStr(meta, "uid");
        var rv = GetStr(meta, "resourceVersion");
        var created = GetStr(meta, "creationTimestamp");
        var kind = GetStr(item, "kind") ?? string.Empty;
        var apiVersion = GetStr(item, "apiVersion") ?? string.Empty;
        var labels = ReadStringMap(meta, "labels");
        var annotations = ReadStringMap(meta, "annotations");

        JsonElement? spec = item.TryGetProperty("spec", out var specEl) ? specEl.Clone() : null;
        JsonElement? status = item.TryGetProperty("status", out var statusEl) ? statusEl.Clone() : null;
        var conditions = ExtractConditions(item);
        var yaml = KubernetesMappingHelpers.SerializeRawJsonWithoutManagedFields(item.GetRawText());

        return new
        {
            name,
            @namespace = ns,
            uid,
            resourceVersion = rv,
            creationTimestamp = created,
            kind,
            apiVersion,
            labels,
            annotations,
            spec,
            status,
            conditions,
            yaml
        };
    }

    private static string? ExtractStatusSummary(JsonElement item)
    {
        if (!item.TryGetProperty("status", out var status) || status.ValueKind != JsonValueKind.Object)
        {
            return null;
        }

        if (status.TryGetProperty("phase", out var phase) && phase.ValueKind == JsonValueKind.String)
        {
            return phase.GetString();
        }

        if (status.TryGetProperty("state", out var state) && state.ValueKind == JsonValueKind.String)
        {
            return state.GetString();
        }

        if (status.TryGetProperty("conditions", out var conds) && conds.ValueKind == JsonValueKind.Array)
        {
            foreach (var c in conds.EnumerateArray())
            {
                var type = GetStr(c, "type");
                var condStatus = GetStr(c, "status");
                if (string.Equals(type, "Ready", StringComparison.OrdinalIgnoreCase))
                {
                    return string.Equals(condStatus, "True", StringComparison.OrdinalIgnoreCase)
                        ? "Ready"
                        : GetStr(c, "reason") ?? "NotReady";
                }
            }
        }

        return null;
    }

    private static object[] ExtractConditions(JsonElement item)
    {
        if (!item.TryGetProperty("status", out var status) || status.ValueKind != JsonValueKind.Object ||
            !status.TryGetProperty("conditions", out var conds) || conds.ValueKind != JsonValueKind.Array)
        {
            return [];
        }

        var list = new List<object>();
        foreach (var c in conds.EnumerateArray())
        {
            list.Add(new
            {
                type = GetStr(c, "type"),
                status = GetStr(c, "status"),
                reason = GetStr(c, "reason"),
                message = GetStr(c, "message"),
                lastTransitionTime = GetStr(c, "lastTransitionTime")
            });
        }
        return list.ToArray();
    }

    private static string? GetStr(JsonElement el, string prop)
    {
        if (el.ValueKind != JsonValueKind.Object) return null;
        return el.TryGetProperty(prop, out var val) && val.ValueKind == JsonValueKind.String
            ? val.GetString()
            : null;
    }

    private static Dictionary<string, string> ReadStringMap(JsonElement el, string prop)
    {
        var dict = new Dictionary<string, string>(StringComparer.Ordinal);
        if (el.ValueKind != JsonValueKind.Object ||
            !el.TryGetProperty(prop, out var map) ||
            map.ValueKind != JsonValueKind.Object)
        {
            return dict;
        }

        foreach (var kv in map.EnumerateObject())
        {
            if (kv.Value.ValueKind == JsonValueKind.String)
            {
                dict[kv.Name] = kv.Value.GetString() ?? string.Empty;
            }
        }
        return dict;
    }
}
