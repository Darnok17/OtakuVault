"use client";

import { EffectComposer, ToneMapping, wrapEffect } from "@react-three/postprocessing";
import { BlendFunction, BloomEffect, ToneMappingMode } from "postprocessing";
import { useThree } from "@react-three/fiber";
import { PHONE_WIDTH } from "@/lib/title-graph-layout";
import type { SceneBloom } from "./scene-theme";

// Post-processing for the experiences (docs/theme-worlds/PLAN.md §2.6): postprocessing merges
// every effect into one fullscreen pass. The web uses it for soft light bleeding off the glowing
// themes' halos, rings and pulses; mounted only on those themes with the effects setting on.
// Static: nothing in it moves, so reduced motion keeps it.

// Bloom that adds light to the colour only and keeps the scene's own alpha. postprocessing's
// stock ADD takes the larger alpha, and the blur's alpha is 1, which would make the transparent
// canvas opaque and hide Matrix's code rain. On the premultiplied canvas the glow still lands on
// whatever shows through.
const KEEP_ALPHA_ADD = "vec4 blend(const in vec4 dst,const in vec4 src,const in float opacity){return vec4(dst.rgb+src.rgb*opacity,dst.a);}";
class GlowEffect extends BloomEffect {
  constructor(options?: ConstructorParameters<typeof BloomEffect>[0]) {
    super({ ...options, blendFunction: BlendFunction.ADD });
    this.blendMode.getShaderCode = () => KEEP_ALPHA_ADD;
  }
}
// wrapEffect sets the blend function and opacity from props, undefined unless given: always give them.
const Glow = wrapEffect(GlowEffect, { blendFunction: BlendFunction.ADD, opacity: 1 });

// UnrealBloom's look (the web's original chain) in postprocessing's mipmap bloom terms, matched
// by eye against screenshots of the old chain: the same threshold with a narrow knee, its five
// mip levels, a wider radius, and a much higher intensity (mipmap bloom's intensity scales a
// normalized blur; Unreal's strength scaled a sum of five). Phones ran the old chain at half
// size, which spread the glow thinner: they get half the intensity and a mip level less, as does
// the governor's cheaper step.
export const bloomOptions = (look: SceneBloom, phone: boolean, cheap: boolean) => ({
  mipmapBlur: true,
  luminanceThreshold: look.threshold,
  luminanceSmoothing: 0.01,
  intensity: look.strength * (phone ? 5 : 14),
  radius: Math.min(0.95, look.radius + (phone ? 0.6 : 0.45)),
  levels: phone || cheap ? 4 : 5,
});

// quality: the governor's step for this pass (0 full; 1 cheaper; 2 and up: off).
export default function Post({ bloom, quality = 0 }: { bloom: SceneBloom; quality?: number }) {
  const phone = useThree((s) => s.size.width <= PHONE_WIDTH);
  if (quality >= 2) return null;
  const opts = bloomOptions(bloom, phone, quality >= 1);
  return (
    // Multisampled on desktop so lines and disc edges stay as smooth as without the composer.
    <EffectComposer multisampling={phone || quality >= 1 ? 0 : 4}>
      <Glow {...opts} />
      {/* The composer turns the renderer's tone mapping off; put the scene's ACES back after the glow. */}
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
