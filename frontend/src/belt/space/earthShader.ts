// Earth's surface fragment shader, kept apart from earth.ts so tests can read it under node.

/** The surface fragment shader (the city-light switch-on repeats lightWave.ts). */
export const EARTH_SURFACE_FRAGMENT = `uniform sampler2D dayMap; uniform sampler2D nightMap; uniform sampler2D specMap; uniform vec3 sunDir; uniform float cityLights;
      uniform float waveSpread; uniform float megacityLead; uniform float waveEdge; uniform float waveFloor; uniform vec2 lightMapSize; uniform float waveCell;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 n = normalize(vN); vec3 v = normalize(cameraPosition - vW);
        // Relief: tilt the normal by the slope of the land height (mountains catch the light).
        float hh = texture2D(specMap, vUv).g;
        vec3 sx = dFdx(vW); vec3 sy = dFdy(vW);
        vec3 r1 = cross(sy, n); vec3 r2 = cross(n, sx);
        float det = dot(sx, r1);
        vec3 grad = sign(det) * (dFdx(hh) * r1 + dFdy(hh) * r2);
        n = normalize(abs(det) * n - grad * 14.0);
        float ndl = dot(n, sunDir); float dayAmt = smoothstep(-0.12, 0.22, ndl);
        vec3 day = texture2D(dayMap, vUv).rgb; vec3 lights = texture2D(nightMap, vUv).rgb; float ocean = texture2D(specMap, vUv).r;
        vec3 h = normalize(sunDir + v); float spec = pow(max(dot(n, h), 0.0), 70.0) * ocean * 2.2;
        vec3 col = day * max(ndl, 0.0) * 1.6 + spec * vec3(1.0, 0.88, 0.7) * step(0.0, ndl);
        // Lights switch in cells of waveCell texels (the glow is blurred over several texels).
        // Jitter and brightness are per cell, so a whole light switches together.
        vec2 cell = floor(floor(vUv * lightMapSize) / waveCell);
        vec2 cellCentre = (cell + 0.5) * waveCell / lightMapSize;
        float jitter = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float bright = dot(texture2DLodEXT(nightMap, cellCentre, 0.0).rgb, vec3(0.299, 0.587, 0.114));
        float onAt = clamp(waveFloor + jitter * waveSpread - bright * megacityLead, waveFloor, 1.0 - waveEdge);
        col += lights * smoothstep(onAt, onAt + waveEdge, 1.0 - dayAmt) * 3.0 * cityLights;
        // A warm band where day meets night.
        col += vec3(1.0, 0.45, 0.15) * exp(-pow(ndl * 7.0, 2.0)) * 0.12;
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        col += vec3(0.22, 0.48, 1.0) * fres * (0.08 + 0.9 * smoothstep(-0.35, 0.4, ndl));
        // A soft pale limb of haze in daylight.
        col += vec3(0.55, 0.75, 1.0) * pow(1.0 - max(dot(n, v), 0.0), 6.0) * dayAmt * 0.22;
        gl_FragColor = vec4(col, 1.0); }`;
