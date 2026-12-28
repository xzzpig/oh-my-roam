{{- define "roam.fullname" -}}
{{- $name := default .Chart.Name .Values.nameOverride -}}
{{- default (printf "%s-%s" .Release.Name $name) .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "roam.selector" -}}
app.kubernetes.io/name: {{ .Chart.Name | quote }}
app.kubernetes.io/instance: {{ .Release.Name | quote }}
{{- end -}}

{{- define "roam.labels" -}}
{{- $labels := include "roam.selector" . | fromYaml -}}
{{- $_ := set $labels "app.kubernetes.io/managed-by" .Release.Service -}}
{{- $_ := set $labels "app.kubernetes.io/version" .Chart.AppVersion -}}
{{- $_ := set $labels "helm.sh/chart" (printf "%s-%s" .Chart.Name .Chart.Version) -}}
{{- merge $labels .Values.commonLabels | toYaml -}}
{{- end -}}

{{- define "roam.metadata" -}}
name: {{ include "roam.fullname" . | quote }}
labels: {{ include "roam.labels" . | nindent 2 }}
{{- end -}}

{{- define "roam.validate" -}}
{{- if and (not .Values.persistence.enabled) .Values.persistence.existingClaim -}}
  {{- fail "persistence.existingClaim requires persistence.enabled=true" -}}
{{- end -}}
{{- $names := dict -}}
{{- range .Values.extraVolumes -}}
  {{- if or (has .name (list "config" "data")) (hasKey $names .name) -}}
    {{- fail (printf "reserved or duplicate volume name: %s" .name) -}}
  {{- end -}}
  {{- $_ := set $names .name true -}}
{{- end -}}
{{- range .Values.extraVolumeMounts -}}
  {{- $path := clean .mountPath -}}
  {{- range $core := list "/home/node/data" "/home/node/.config/pi/server/default/pi.json" "/opt/roam" -}}
    {{- if or (eq $path "/") (eq $path $core) (hasPrefix (printf "%s/" $path) $core) (hasPrefix (printf "%s/" $core) $path) -}}
      {{- fail (printf "mount overlaps Roam core path: %s" $path) -}}
    {{- end -}}
  {{- end -}}
  {{- if not (hasKey $names .name) -}}
    {{- fail (printf "missing extraVolume: %s" .name) -}}
  {{- end -}}
{{- end -}}
{{- end -}}

{{- define "roam.publicUrlCheck" -}}
{{- range .Values.env -}}
  {{- if eq .name "ROAM_PUBLIC_URL" }}{{ fail "use publicUrl instead of env.ROAM_PUBLIC_URL" }}{{ end -}}
{{- end -}}
{{- if .Values.publicUrl.enabled -}}
  {{- $url := .Values.publicUrl.url -}}
  {{- if not (regexMatch `^https://([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+([a-zA-Z]{1,63}|(?i:xn--[a-z0-9-]{0,58}[a-z0-9]))(:[1-9][0-9]{0,4})?/?$` $url) -}}
    {{- fail "publicUrl.url requires a single HTTPS DNS origin" -}}
  {{- end -}}
  {{- $host := (urlParse $url).host | splitList ":" -}}
  {{- if or (gt (len (first $host)) 253) (and (eq (len $host) 2) (gt (int (last $host)) 65535)) -}}
    {{- fail "invalid publicUrl host or port" -}}
  {{- end -}}
{{- end -}}
{{- end -}}

{{- define "roam.piJson" -}}
{{- $pi := deepCopy .Values.config.pi }}
{{- if .Values.publicUrl.enabled }}
  {{- $plugins := dig "plugins" (dict) $pi }}
  {{- if not (kindIs "map" $plugins) }}{{ fail "pi.plugins must be an object" }}{{ end }}
  {{- $sources := dig "sources" (list) $plugins }}
  {{- if not (kindIs "slice" $sources) }}{{ fail "pi.plugins.sources must be an array" }}{{ end }}
  {{- $source := "npm:@xzzpig/pi-roam-public-url@0.1.0" }}
  {{- range $sources }}
    {{- if and (regexMatch `^npm:@xzzpig/pi-roam-public-url(@|$)` .) (ne . $source) }}
      {{- fail "conflicting Public URL plugin version" }}
    {{- end }}
  {{- end }}
  {{- $_ := set $plugins "sources" (append (without $sources $source) $source) }}
  {{- $_ := set $pi "plugins" $plugins }}
{{- end }}
{{- $pi | mustToJson -}}
{{- end -}}
