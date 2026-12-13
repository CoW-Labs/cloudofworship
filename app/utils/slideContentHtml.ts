export const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;")

export const timeSlideLabelHtml = (label = "") =>
  label ? `<p class="countdown-label" style="line-height: 1;">${escapeHtml(label)}</p>` : ""
