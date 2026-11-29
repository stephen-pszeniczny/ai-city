// The skills web's glow shaders, copied from the approved mockup (skills-web-v4.html).
// `shade` is the orb's kind code from graph.ts: 0 Overview/hub, 1 ready competency,
// 1.5 still to do, 1.8 the suggested next one, 2 skill, 3 evidence.

export const NODE_VERTEX = `
  attribute float size; attribute float shade; attribute float dim; attribute float born;
  varying vec3 vCol; varying float vKind; varying float vA;
  uniform float uTime; uniform float uScale;
  void main(){
    vCol = color; vKind = shade;
    float grow = smoothstep(born, born + 0.5, uTime);
    vA = dim * grow;
    vec4 mv = modelViewMatrix * vec4(position,1.0);
    float pulse = 1.0 + 0.025 * sin(uTime * 1.3 + position.x * 0.05);
    float room = shade > 2.5 ? 1.5 : 2.2;
    gl_PointSize = size * room * pulse * uScale * (1250.0 / -mv.z) * (0.6 + 0.4 * grow);
    gl_Position = projectionMatrix * mv;
  }`;

export const NODE_FRAGMENT = `
  varying vec3 vCol; varying float vKind; varying float vA;
  uniform float uTime;
  void main(){
    vec2 p = gl_PointCoord - 0.5; float d = length(p) * 2.0;
    if (d > 1.0) discard;
    float a; vec3 c = vCol;
    if (vKind > 1.7 && vKind < 1.9) {          // the suggested next competency: slow white breath
      float breath = 0.25 + 0.75 * (0.5 + 0.5 * sin(uTime * 6.2832 / 5.0));
      float body = 1.0 - smoothstep(0.08, 0.2, d);
      float glow = exp(-d * d * 6.0) * 0.8;
      c = vec3(1.0);
      a = max(body * 0.9, glow) * breath;
    } else if (vKind > 1.4 && vKind < 1.6) {   // competency still to do: hollow dashed ring
      float ring = smoothstep(0.62, 0.70, d) * (1.0 - smoothstep(0.80, 0.88, d));
      float ang = atan(p.y, p.x);
      ring *= step(0.0, sin(ang * 8.0 + uTime * 0.6));
      a = ring * 0.85 + exp(-d * d * 9.0) * 0.06;
    } else {
      bool ev = vKind > 2.5;
      float bodyR = ev ? 0.36 : 0.30;
      float hot  = 1.0 - smoothstep(0.0, bodyR * 0.45, d);        // white-hot centre
      float body = 1.0 - smoothstep(bodyR * 0.55, bodyR, d);      // the orb itself
      float glow = exp(-d * d * (ev ? 12.0 : 10.0)) * (ev ? 0.32 : 0.42); // light spilling out
      c = mix(c, vec3(1.0), hot * 0.4);
      a = max(body, glow);
    }
    gl_FragColor = vec4(c * (vKind > 2.5 ? 0.95 : 1.1), a * vA);
  }`;

export const LINK_VERTEX = `
  attribute float alpha; attribute float born; varying vec3 vC; varying float vA; uniform float uTime;
  void main(){
    vC = color; vA = alpha * smoothstep(born + 0.2, born + 0.8, uTime);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
  }`;

export const LINK_FRAGMENT = `
  varying vec3 vC; varying float vA;
  void main(){ gl_FragColor = vec4(vC, vA); }`;
