/** Sun, sky, clouds and the air that turns distant ridges blue. */
import {
  BackSide,
  type Material,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from 'three';

/** Towards the sun: late afternoon. */
export const SUN = new Vector3(0.62, 0.56, 0.42).normalize();

const vec3 = (v: Vector3) => `vec3(${v.x.toFixed(5)}, ${v.y.toFixed(5)}, ${v.z.toFixed(5)})`;

/** Clear sky in a direction. The air in front of the land uses it too, so the two always match. */
const SKY_GLSL = /* glsl */ `
const vec3 SUN_DIR = ${vec3(SUN)};
vec3 clearSky(vec3 dir) {
  float up = max(dir.y, 0.0);
  float toSun = max(dot(dir, SUN_DIR), 0.0);
  vec3 sky = mix(vec3(0.46, 0.62, 0.80), vec3(0.075, 0.20, 0.50), 1.0 - exp(-up * 3.4));
  sky = mix(sky, vec3(0.93, 0.76, 0.60), exp(-up * 8.0) * (0.16 + 0.55 * toSun * toSun));
  sky += vec3(1.0, 0.72, 0.42) * (0.16 * pow(toSun, 5.0) + 0.35 * pow(toSun, 40.0));
  return sky;
}
`;

const AIR_GLSL = /* glsl */ `
${SKY_GLSL}
vec3 throughAir(vec3 colour, vec3 viewPosition) {
  float far = length(viewPosition);
  vec3 dir = normalize((vec4(viewPosition, 0.0) * viewMatrix).xyz);
  float low = min(cameraPosition.y, cameraPosition.y + dir.y * far);
  vec3 left = exp(-far * (vec3(0.000075, 0.000108, 0.000155) + 0.00004 * exp(-max(low, 0.0) / 90.0)));
  return mix(clearSky(vec3(dir.x, max(dir.y, 0.03), dir.z)) * 0.92, colour, left);
}
`;

type Shader = WebGLProgramParametersWithUniforms;

/** Puts air between the camera and a material. `edit` may change the shader further. */
export function inAir<T extends Material>(
  material: T,
  key = '',
  edit?: (shader: Shader) => void,
): T {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${AIR_GLSL}`)
      .replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        gl_FragColor.rgb = throughAir(gl_FragColor.rgb, -vViewPosition);`,
      );
    edit?.(shader);
  };
  material.customProgramCacheKey = () => `air-${key}`;
  return material;
}

/** Leaves are lit as part of a round crown, whichever side of a card is seen. */
export function leafLight(shader: Shader) {
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <normal_fragment_begin>',
      `float faceDirection = 1.0;
      vec3 normal = normalize(vNormal);
      vec3 nonPerturbedNormal = normal;`,
    )
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      // Sunlight coming through the leaves.
      float through = pow(max(dot(normalize(-vViewPosition), (viewMatrix * vec4(SUN_DIR, 0.0)).xyz), 0.0), 3.0);
      reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.1, 1.0, 0.35) * (0.10 + 0.7 * through);
      reflectedLight.directSpecular *= 0.0;
      reflectedLight.indirectSpecular *= 0.0;`,
    );
}

/** The sky dome. With `horizon` it also draws dark hills all round, for reflections. */
export function createSky(noise: Texture, horizon = false) {
  const uTime = { value: 0 };
  const material = new ShaderMaterial({
    side: BackSide,
    depthWrite: false,
    uniforms: { tNoise: { value: noise }, uTime },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
        gl_Position.z = gl_Position.w * 0.99999;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D tNoise;
      uniform float uTime;
      varying vec3 vDir;
      ${SKY_GLSL}
      float cloud(vec2 p) {
        float n = texture2D(tNoise, p).r * 0.62 + texture2D(tNoise, p * 3.1 + 0.37).r * 0.26
          + texture2D(tNoise, p * 7.3 + 0.11).a * 0.12;
        return n;
      }
      void main() {
        vec3 dir = normalize(vDir);
        vec3 sky = clearSky(dir);
        float toSun = max(dot(dir, SUN_DIR), 0.0);
        if (dir.y > 0.0) {
          vec2 p = dir.xz / (dir.y + 0.16) * 0.105 + uTime * vec2(0.00022, 0.00012);
          float n = cloud(p);
          float cover = smoothstep(0.52, 0.72, n);
          // Thicker towards the sun means more shade here.
          float shade = clamp((cloud(p + SUN_DIR.xz * 0.012) - n) * 5.0 + (n - 0.55) * 1.7, 0.0, 1.0);
          vec3 lit = vec3(1.12, 1.03, 0.94) + vec3(0.9, 0.65, 0.4) * pow(toSun, 8.0);
          vec3 colour = mix(lit, vec3(0.50, 0.56, 0.68), shade);
          sky = mix(sky, mix(clearSky(vec3(dir.x, 0.03, dir.z)), colour, smoothstep(0.0, 0.2, dir.y)),
            cover * smoothstep(0.015, 0.13, dir.y) * 0.93);
          // High thin streaks.
          float wisp = texture2D(tNoise, dir.xz / (dir.y + 0.3) * vec2(0.09, 0.34)).g;
          sky += vec3(0.20) * smoothstep(0.42, 0.9, wisp) * smoothstep(0.1, 0.45, dir.y);
        }
        sky += vec3(14.0, 11.0, 8.0) * smoothstep(0.99955, 0.99985, toSun);
        ${
          horizon
            ? /* glsl */ `
        float turn = atan(dir.z, dir.x) / 6.28318;
        float crest = 0.05 + 0.20 * texture2D(tNoise, vec2(turn * 2.0, 0.3)).r;
        vec3 land = mix(vec3(0.075, 0.095, 0.05), vec3(0.20, 0.27, 0.34), smoothstep(-0.12, crest, dir.y));
        sky = mix(land, sky, smoothstep(crest - 0.012, crest + 0.012, dir.y));`
            : ''
        }
        gl_FragColor = vec4(sky, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new SphereGeometry(1, 32, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 10;
  return { mesh, material, uTime };
}
