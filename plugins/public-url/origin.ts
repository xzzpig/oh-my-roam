import { domainToUnicode } from "node:url";

// Accept one DNS origin, never URL credentials, paths, wildcards or IP literals.
export function publicOrigin(value: string | undefined): URL | undefined {
  if (!value) return;
  const match = /^https:\/\/([a-zA-Z0-9.-]+)(?::[1-9][0-9]{0,4})?\/?$/.exec(
    value,
  );
  if (!match) return;
  const hostname = match[1]!;
  const labels = hostname.split(".");
  if (
    labels.some(
      (label) =>
        /^xn--/i.test(label) && !/[^\x00-\x7F]/.test(domainToUnicode(label)),
    )
  )
    return;
  if (
    hostname.length > 253 ||
    labels.length < 2 ||
    !/^(?:[a-z]+|xn--[a-z0-9-]+)$/i.test(labels.at(-1)!) ||
    labels.some(
      (label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label),
    )
  )
    return;
  return URL.parse(value) ?? undefined;
}

export function configuredOrigin(value: string | undefined): URL | undefined {
  const url = publicOrigin(value);
  if (value && !url) {
    console.warn(
      "Public URL: invalid ROAM_PUBLIC_URL; use an HTTPS domain such as https://roam.example.org:8443.",
    );
  }
  return url;
}
