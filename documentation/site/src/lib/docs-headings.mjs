import { esc } from '../../../../scripts/theme.mjs';

/** Add static, keyboard-accessible section links without changing existing IDs. */
export function headingPermalinks(html) {
  return html.replace(/<h([1-6])\b([^>]*\bid="([^"]+)"[^>]*)>([\s\S]*?)<\/h\1>/g, (whole, depth, attributes, id, content) => {
    if (/<a\b[^>]*class="[^"]*\banchor\b[^>]*aria-label=/.test(content)) return whole;
    const title = content.replace(/<a\b[^>]*class="[^"]*\banchor\b[^>]*>[\s\S]*?<\/a>/g, '');
    const label = title.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
    return `<h${depth}${attributes} aria-label="${esc(label)}"><a class="anchor section-permalink" href="#${esc(id)}" aria-label="Permalink to ${esc(label)}">#</a>${title}</h${depth}>`;
  });
}
