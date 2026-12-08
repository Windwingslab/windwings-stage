import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';

/**
 * Unified high-performance Notch-style Post-FX ShaderPass.
 * Combines Kaleidoscope Mirror, Cyber Glitch/Scanlines, Radial Chromatic Aberration,
 * Hue Shift, and Stage Vignette into a single fullscreen pass for rock-solid 60 FPS.
 */
const StagePostFXShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uKaleidoEnabled: { value: 0 },
    uKaleidoSides: { value: 6.0 },
    uKaleidoAngle: { value: 0.0 },
    uGlitchEnabled: { value: 0 },
    uGlitchIntensity: { value: 0.0 },
    uScanlines: { value: 0.0 },
    uChromaticEnabled: { value: 0 },
    uAberration: { value: 0.0 },
    uHueShift: { value: 0.0 },
    uVignette: { value: 0.0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;

    uniform float uKaleidoEnabled;
    uniform float uKaleidoSides;
    uniform float uKaleidoAngle;

    uniform float uGlitchEnabled;
    uniform float uGlitchIntensity;
    uniform float uScanlines;

    uniform float uChromaticEnabled;
    uniform float uAberration;
    uniform float uHueShift;
    uniform float uVignette;

    varying vec2 vUv;

    float hash11(float p) {
      p = fract(p * 0.1031);
      p *= p + 33.33;
      p *= p + p;
      return fract(p);
    }

    vec3 hueRotate(vec3 col, float angle) {
      const vec3 k = vec3(0.57735, 0.57735, 0.57735);
      float cosAngle = cos(angle);
      return col * cosAngle + cross(k, col) * sin(angle) + k * dot(k, col) * (1.0 - cosAngle);
    }

    void main() {
      vec2 uv = vUv;

      // 1. Kaleidoscope polar mirror fold
      if (uKaleidoEnabled > 0.5 && uKaleidoSides >= 2.0) {
        vec2 p = uv - 0.5;
        float r = length(p);
        float a = atan(p.y, p.x) + uKaleidoAngle;
        float tau = 6.28318530718;
        float sector = tau / floor(uKaleidoSides + 0.5);
        a = mod(a, sector);
        a = abs(a - sector * 0.5);
        uv = vec2(cos(a), sin(a)) * r + 0.5;
      }

      // 2. Cyber Glitch horizontal slice displacement
      float glitchShift = 0.0;
      if (uGlitchEnabled > 0.5 && uGlitchIntensity > 0.005) {
        float sliceY = floor(uv.y * 28.0);
        float rnd = hash11(sliceY + floor(uTime * 18.0) * 13.7);
        if (rnd > 1.0 - min(0.65, uGlitchIntensity * 0.55)) {
          glitchShift = (hash11(sliceY * 3.1 + uTime) - 0.5) * 0.14 * uGlitchIntensity;
          uv.x = fract(uv.x + glitchShift);
        }
      }

      // 3. Radial Chromatic Aberration (RGB split)
      vec3 col;
      float chromaAmt = 0.0;
      if (uChromaticEnabled > 0.5) {
        chromaAmt += uAberration * 0.012;
      }
      if (uGlitchEnabled > 0.5) {
        chromaAmt += abs(glitchShift) * 0.45 + uGlitchIntensity * 0.004;
      }

      if (chromaAmt > 0.0002) {
        vec2 dir = (uv - 0.5) * chromaAmt;
        float r = texture2D(tDiffuse, clamp(uv + dir, 0.001, 0.999)).r;
        float g = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).g;
        float b = texture2D(tDiffuse, clamp(uv - dir, 0.001, 0.999)).b;
        col = vec3(r, g, b);
      } else {
        col = texture2D(tDiffuse, clamp(uv, 0.001, 0.999)).rgb;
      }

      // 4. Hue Shift & Stage Vignette
      if (uChromaticEnabled > 0.5) {
        if (abs(uHueShift) > 0.002) {
          col = hueRotate(col, uHueShift * 6.2831853);
        }
        if (uVignette > 0.002) {
          float dist = length(vUv - 0.5);
          float vig = smoothstep(0.95, 0.28, dist * (1.0 + uVignette * 0.75));
          col *= mix(1.0, vig, uVignette);
        }
      }

      // 5. CRT Scanlines
      if (uGlitchEnabled > 0.5 && uScanlines > 0.005) {
        float scan = sin(vUv.y * 680.0 + uTime * 8.0) * 0.5 + 0.5;
        col *= 1.0 - scan * uScanlines * 0.38;
      }

      gl_FragColor = vec4(col, 1.0);
    }
  `,
};

export function createStagePostFXPass(): ShaderPass {
  return new ShaderPass(StagePostFXShader);
}
