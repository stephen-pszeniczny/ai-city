// A development-only look at the traffic: /?trafficPreview lets a live-check script force a
// flight or a phase (see Traffic.tsx). The production build ignores it (the hook is only
// installed when import.meta.env.DEV is true).

export function trafficPreviewOn(search: string): boolean {
  return new URLSearchParams(search).has("trafficPreview");
}
