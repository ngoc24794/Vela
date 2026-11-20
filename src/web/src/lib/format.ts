const EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatDateTime(iso: string | Date, lang: string): string {
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || "-");
  const pad = (n: number) => String(n).padStart(2, "0");
  const dd = pad(d.getUTCDate());
  const mm = pad(d.getUTCMonth() + 1);
  const yyyy = d.getUTCFullYear();
  const HH = pad(d.getUTCHours());
  const MM = pad(d.getUTCMinutes());
  if (lang === "vi") return `${dd}/${mm}/${yyyy} ${HH}:${MM}`;
  return `${EN_MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${yyyy} ${HH}:${MM}`;
}

export function formatDate(isoDate: string, lang: string): string {
  if (!isoDate) return "-";
  const parts = isoDate.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDate;
  const [y, m, d] = parts.map(Number);
  const pad = (n: number) => String(n).padStart(2, "0");
  if (lang === "vi") return `${pad(d)}/${pad(m)}/${y}`;
  return `${EN_MONTHS[(m - 1 + 12) % 12]} ${d}, ${y}`;
}

export function formatRelativeTime(iso: string | Date, lang: string, refMs = Date.now()): string {
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso || "-");
  const diffMin = Math.max(0, Math.round((refMs - d.getTime()) / 60000));
  if (diffMin < 1) return lang === "vi" ? "vừa xong" : "just now";
  if (diffMin < 60) return lang === "vi" ? `${diffMin} phút trước` : `${diffMin}m ago`;
  const diffH = Math.round(diffMin / 60);
  if (diffH < 24) return lang === "vi" ? `${diffH} giờ trước` : `${diffH}h ago`;
  const diffD = Math.round(diffH / 24);
  return lang === "vi" ? `${diffD} ngày trước` : `${diffD}d ago`;
}

export function formatAge(iso: string | undefined, refMs = Date.now()): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const diffSec = Math.max(0, Math.floor((refMs - d.getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffH = Math.floor(diffMin / 60);
  if (diffH < 24) return `${diffH}h`;
  return `${Math.floor(diffH / 24)}d`;
}

export function formatBytes(n: number): string {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}

export function pluralize(lang: string, count: number, enOne: string, enOther: string, viOther?: string): string {
  if (lang === "vi") return `${count} ${viOther || enOther}`;
  return `${count} ${count === 1 ? enOne : enOther}`;
}
