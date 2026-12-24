import * as THREE from "three";

/** Gradient sky whose horizon equals the fog colour, with sun, haze glow and drifting clouds. */
export function makeSky() {
  const uniforms = {
    zenith: { value: new THREE.Color() },
    horizon: { value: new THREE.Color() },
    sunColor: { value: new THREE.Color() },
    sunDir: { value: new THREE.Vector3(0, 1, 0) },
    clouds: { value: 0.3 },
    cloudColor: { value: new THREE.Color() },
    time: { value: 0 },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position,1.0); gl_Position = p.xyww; }`,
    fragmentShader: `
      uniform vec3 zenith, horizon, sunColor, sunDir, cloudColor; uniform float clouds, time; varying vec3 vDir;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
      float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
        return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
      float fbm(vec2 p){ float v=0.0, a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p=p*2.03+7.1; a*=0.5; } return v; }
      void main(){
        vec3 d = normalize(vDir);
        float h = max(d.y, 0.0);
        vec3 c = mix(horizon, zenith, pow(smoothstep(0.0, 0.65, h), 0.65));
        float s = max(dot(d, sunDir), 0.0);
        c += sunColor * (pow(s, 6.0)*0.22 + pow(s, 80.0)*0.5);
        c += sunColor * smoothstep(0.99955, 0.99975, s) * 6.0;
        if (d.y > 0.02) {
          vec2 uv = d.xz / (d.y + 0.12) * 1.3 + vec2(time*0.006, time*0.002);
          float n = fbm(uv);
          float k = smoothstep(1.0 - clouds*0.8, 1.15 - clouds*0.5, n + 0.25) * smoothstep(0.02, 0.25, d.y);
          vec3 cc = cloudColor * (0.75 + 0.45*fbm(uv*2.3 + 3.0)) + sunColor*pow(s,4.0)*0.3;
          c = mix(c, cc, k*0.85);
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return { mesh, uniforms };
}
