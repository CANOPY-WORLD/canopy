import * as THREE from 'three';

// The cutaway supplies four inward distances to the sides of its expanded
// rectangle and a fifth to the bottom. Use the renderer's existing uniforms:
// they follow both the selected station and the live camera.
export function createStationGroundBorder() {
  const saved = new Map();
  function add(material) {
    if (saved.has(material) || material.transparent || !material.depthWrite ||
        material.depthFunc !== THREE.LessEqualDepth) return;
    const compile = material.onBeforeCompile;
    const cache = material.customProgramCacheKey;
    const originalKey = cache.call(material);
    saved.set(material, {compile, cache});
    material.onBeforeCompile = function(shader, renderer) {
      compile.call(this, shader, renderer);
      if (!renderer.capabilities.logarithmicDepthBuffer) return;
      shader.fragmentShader = shader.fragmentShader.replace('#include <clipping_planes_fragment>', `
        bool fillGroundBorder = false;
        #if NUM_CLIPPING_PLANES == 5 && UNION_CLIPPING_PLANES == 0 && defined(USE_LOGARITHMIC_DEPTH_BUFFER)
          float dx = min(dot(vClipPosition, clippingPlanes[0].xyz) - clippingPlanes[0].w,
                         dot(vClipPosition, clippingPlanes[1].xyz) - clippingPlanes[1].w);
          float dz = min(dot(vClipPosition, clippingPlanes[2].xyz) - clippingPlanes[2].w,
                         dot(vClipPosition, clippingPlanes[3].xyz) - clippingPlanes[3].w);
          float nearestSide = min(dx, dz);
          float aboveBottom = dot(vClipPosition, clippingPlanes[4].xyz) - clippingPlanes[4].w;
          fillGroundBorder = nearestSide >= 0.0 && nearestSide <= 1.95 && aboveBottom > 0.0;
        #endif
        if (!fillGroundBorder) {
          #include <clipping_planes_fragment>
        }`).replace('#include <logdepthbuf_fragment>', `
          #include <logdepthbuf_fragment>
          #ifdef USE_LOGARITHMIC_DEPTH_BUFFER
            if (fillGroundBorder) gl_FragDepth = 1.0;
          #endif`);
    };
    material.customProgramCacheKey = () => originalKey + '|station-background-border-native-planes';
    material.needsUpdate = true;
  }
  function restore() {
    for (const [material, {compile, cache}] of saved) {
      material.onBeforeCompile = compile;
      material.customProgramCacheKey = cache;
      material.needsUpdate = true;
    }
    saved.clear();
  }
  return {add, restore};
}
