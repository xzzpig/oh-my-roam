import { lookup } from "node:dns/promises";
import type { LookupAddress } from "node:dns";
import { isIP, type LookupFunction } from "node:net";
import ipaddr from "ipaddr.js";
import { Client } from "undici";
import { Readability } from "@mozilla/readability";
import { parseHTML } from "linkedom";
import { extractText, getDocumentProxy } from "unpdf";

// The native entry supplies pi-web-access's fetchRemoteUrl. Keep its DNS and
// redirect checks, but never allow a second resolution at connection time.
type Remote = (
  url: string,
  init: Record<string, never>,
  options: {
    trustEnvProxy: false;
    allowRanges: never[];
    lookup: (host: string) => Promise<LookupAddress[]>;
    fetch: (url: URL) => Promise<Response>;
  },
) => Promise<Response>;
const limit = 16 * 1024 * 1024;
const global6 = ipaddr.parseCIDR("2000::/3");
const special6 = ["2001::/23", "2001:db8::/32", "3fff::/20"].map((cidr) =>
  ipaddr.parseCIDR(cidr),
);

export function publicAddress(address: string) {
  if (!isIP(address) || address.includes("%")) return false;
  const ip = ipaddr.process(address);
  return (
    ip.range() === "unicast" &&
    (ip.kind() === "ipv4" ||
      (ip.match(global6) && !special6.some((range) => ip.match(range))))
  );
}

function hostname(url: URL) {
  return url.hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();
}

export function pinnedLookup(
  host: string,
  addresses: LookupAddress[],
): LookupFunction {
  if (
    !addresses.length ||
    addresses.some(
      ({ address, family }) =>
        !publicAddress(address) || isIP(address) !== family,
    )
  )
    throw new Error("Non-public destination");
  return (name, options, callback) => {
    if (name.replace(/\.$/, "").toLowerCase() !== host)
      return callback(new Error("Unexpected hostname"), "");
    const first = addresses[0]!;
    if (options.all) callback(null, addresses);
    else callback(null, first.address, first.family);
  };
}

async function download(
  remote: Remote,
  url: string,
  signal: AbortSignal,
  check?: () => Promise<void>,
) {
  let resolved: { host: string; addresses: LookupAddress[] } | undefined;
  return remote(
    url,
    {},
    {
      allowRanges: [],
      trustEnvProxy: false,
      async lookup(host) {
        signal.throwIfAborted();
        if (
          !host.includes(".") ||
          /\.(?:internal|local|localhost|svc|localdomain)$/.test(host)
        )
          throw new Error("Internal hostname");
        const addresses = await lookup(host, { all: true, verbatim: true });
        resolved = { host, addresses };
        return addresses;
      },
      async fetch(target) {
        signal.throwIfAborted();
        if (target.username || target.password)
          throw new Error("URL credentials not allowed");
        const host = hostname(target);
        const family = isIP(host);
        const addresses = family
          ? [{ address: host, family }]
          : resolved?.host === host
            ? resolved.addresses
            : [];
        resolved = undefined;
        if (target.protocol !== "https:" && target.protocol !== "http:")
          throw new Error("Unsupported protocol");
        await check?.();
        signal.throwIfAborted();
        const client = new Client(target.origin, {
          connect: { lookup: pinnedLookup(host, addresses) },
        });
        try {
          const reply = await client.request({
            method: "GET",
            path: target.pathname + target.search,
            signal,
            headers: { "accept-encoding": "identity" },
          });
          const status = reply.statusCode;
          const headers = {
            location: String(reply.headers.location ?? ""),
            "content-type": String(reply.headers["content-type"] ?? ""),
          };
          if (status >= 300 && status < 400)
            return new Response(null, { status, headers });
          if (status !== 200 || Number(reply.headers["content-length"]) > limit)
            throw new Error("Invalid page response");
          const chunks: Uint8Array[] = [];
          let size = 0;
          for await (const chunk of reply.body) {
            size += chunk.byteLength;
            if (size > limit) throw new Error("Page too large");
            chunks.push(chunk);
          }
          return new Response(Buffer.concat(chunks), { headers });
        } finally {
          await client.destroy();
        }
      },
    },
  );
}

export async function parsePage(bytes: Uint8Array, type: string) {
  const mime = type.split(";")[0]?.trim().toLowerCase();
  if (
    mime === "application/pdf" ||
    Buffer.from(bytes.subarray(0, 5)).toString() === "%PDF-"
  ) {
    const pdf = await getDocumentProxy(bytes, {
      useSystemFonts: false,
      disableFontFace: true,
      disableAutoFetch: true,
      disableStream: true,
      disableRange: true,
      verbosity: 0,
    });
    try {
      return {
        title: "PDF",
        content: (await extractText(pdf, { mergePages: true })).text,
      };
    } finally {
      await pdf.loadingTask.destroy();
    }
  }
  if (mime === "text/plain")
    return { title: "", content: new TextDecoder().decode(bytes) };
  if (mime && mime !== "text/html" && mime !== "application/xhtml+xml")
    throw new Error("Unsupported page type");
  const { document } = parseHTML(new TextDecoder().decode(bytes));
  for (const element of document.querySelectorAll(
    "script,style,iframe,noscript,object,embed,template",
  ))
    element.remove();
  const title = document.title;
  const text = document.body?.textContent;
  const article = new Readability(document).parse();
  return {
    title: article?.title || title || "",
    content: (article?.textContent || text || "").trim(),
  };
}

export async function readPage(
  remote: Remote,
  url: string,
  signal: AbortSignal,
  check?: () => Promise<void>,
) {
  try {
    const response = await download(remote, url, signal, check);
    if (!response.ok) throw new Error("Page unavailable");
    const page = await parsePage(
      new Uint8Array(await response.arrayBuffer()),
      response.headers.get("content-type") ?? "",
    );
    signal.throwIfAborted();
    if (!page.content) throw new Error("Empty document");
    return { url, ...page, error: null };
  } catch {
    signal.throwIfAborted();
    return {
      url,
      title: "",
      content: "",
      error: "Web Access: page blocked or unavailable.",
    };
  }
}
