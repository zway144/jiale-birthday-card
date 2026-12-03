export const windGLSL = `
  uniform float uTime, uGustStrength, uGustProgress;
  const vec2 windHeading = vec2(0.97, 0.24);

  float gustAt(vec2 p, float lag) {
    float d = (p.x + .38*p.y - mix(-2.48, 2.48, uGustProgress - lag)) / .62;
    return uGustStrength * exp(-d*d);
  }

  float breezeAt(vec2 p, float lag) {
    float time = uTime - lag*1.65;
    return sin(11.*p.x + 6.*p.y - time*1.9)*.57
      + sin(6.*p.x - 12.*p.y - time*2.8)*.25;
  }
`;

export const valueNoiseGLSL = `
  float noiseHash(vec2 p) {
    vec3 q = fract(vec3(p.xyx)*.1031);
    q += dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }

  // The last two components are the analytic slope of the interpolated value.
  vec3 vnoiseSlope(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 w = f*f*f*(10.+f*(-15.+6.*f));
    vec2 dw = 30.*f*f*(f-1.)*(f-1.);
    float a = noiseHash(i), b = noiseHash(i+vec2(1.,0.));
    float c = noiseHash(i+vec2(0.,1.)), d = noiseHash(i+1.);
    float lower = mix(a,b,w.x), upper = mix(c,d,w.x);
    return vec3(mix(lower,upper,w.y), dw.x*mix(b-a,d-c,w.y), dw.y*(upper-lower));
  }
  float vnoise(vec2 p) {
    return vnoiseSlope(p).x;
  }
`;
