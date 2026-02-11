import { formatDistanceToNow, format } from "date-fns";
import type { Memory, TagCount } from "./store.ts";

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + "…";
}

export function formatShort(mem: Memory): string {
  const tags = mem.tags.length ? ` [${mem.tags.join(", ")}]` : "";
  const title = mem.title ?? truncate(mem.content.replace(/\n/g, " "), 60);
  const age = formatDistanceToNow(mem.created_at, { addSuffix: true });
  const images = mem.image_count > 0 ? ` 📎${mem.image_count}img` : "";
  return `${mem.id}  ${mem.type.padEnd(8)}  ${age.padStart(16)}  ${title}${tags}${images}`;
}

export function formatFull(mem: Memory): string {
  const lines: string[] = [
    `id:      ${mem.id}`,
    ...(mem.title ? [`title:   ${mem.title}`] : []),
    `type:    ${mem.type}`,
    `tags:    ${mem.tags.length ? mem.tags.join(", ") : "(none)"}`,
    ...(mem.source ? [`source:  ${mem.source}`] : []),
    `created: ${format(mem.created_at, "yyyy-MM-dd HH:mm:ss")}`,
    ...(mem.updated_at !== mem.created_at
      ? [`updated: ${format(mem.updated_at, "yyyy-MM-dd HH:mm:ss")}`]
      : []),
    ...(mem.image_count > 0 ? [`images:  ${mem.image_count}`] : []),
    "---",
    mem.content,
  ];
  return lines.join("\n");
}

export function formatJson(data: Memory | Memory[] | TagCount[]): string {
  return JSON.stringify(data, null, 2);
}

export function formatTagList(tags: TagCount[]): string {
  if (tags.length === 0) return "No tags.";
  return tags.map((t) => `${t.tag.padEnd(20)} ${t.count}`).join("\n");
}
