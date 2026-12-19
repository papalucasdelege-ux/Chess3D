import * as THREE from 'three';

interface CachedUdoTextures {
  bodyColorMap: THREE.CanvasTexture;
  headColorMap: THREE.CanvasTexture;
  earColorMap: THREE.CanvasTexture;
  eyeColorMap: THREE.CanvasTexture;
  wireBumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  shadowMap: THREE.CanvasTexture;
  sparkleStarMap: THREE.CanvasTexture;
  sparkleMoteMap: THREE.CanvasTexture;
}

let cachedUdoTextures: CachedUdoTextures | null = null;

const IS_MOBILE_DEVICE =
  typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent);

// Pre-allocated math helpers for zero-GC per-frame sparkle updates
const _sparkleMat4 = new THREE.Matrix4();
const _sparkleQuat = new THREE.Quaternion();
const _sparkleRollQuat = new THREE.Quaternion();
const _sparkleIdentityQuat = new THREE.Quaternion();
const _sparkleScaleVec = new THREE.Vector3();
const _sparkleZeroScale = new THREE.Vector3(0, 0, 0);
const _sparkleColor = new THREE.Color();
const _sparkleZAxis = new THREE.Vector3(0, 0, 1);
const _sparkleUpAxis = new THREE.Vector3(0, 1, 0);
const _sparkleFwd = new THREE.Vector3();
const _sparkleRight = new THREE.Vector3();
const _sparkleSpawnPos = new THREE.Vector3();

const SPARKLE_STAR_COUNT = 116;
const SPARKLE_MOTE_COUNT = 168;

const SPARKLE_PALETTE: ReadonlyArray<readonly [number, number, number]> = [
  [1.0, 0.91, 0.48], // warm radiant champagne gold
  [1.0, 0.97, 0.82], // incandescent cream-white gold
  [1.0, 0.82, 0.31], // rich honey-amber gold
  [1.0, 0.94, 0.62], // luminous lemon-gold glint
  [0.94, 0.97, 1.0], // subtle celestial silver-blue glint echoing Angel's sash
];

/**
 * Generates and caches procedural CanvasTextures for Udo in his clean, adorable
 * snowy-white & charcoal-patch Jack Russell Terrier puppy state:
 * - Pure snowy-white fluffy puppy body, neck, throat, chest, legs, and tail (no gray neck ring)
 * - Classic symmetrical charcoal-grizzle eye/ear patches with a clean snowy-white forehead blaze
 *   flowing seamlessly into his fluffy white puppy muzzle and snowy-white neck
 * - Dark folded V-shaped terrier puppy ears and soulful glossy dark puppy eyes
 */
function getUdoTextures(): CachedUdoTextures {
  if (cachedUdoTextures) return cachedUdoTextures;

  let seed = 4729;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 1. Pure Snowy-White Fluffy Puppy Coat Texture (512x512)
  const bodySize = 512;
  const bodyCanvas = document.createElement('canvas');
  bodyCanvas.width = bodySize;
  bodyCanvas.height = bodySize;
  const bCtx = bodyCanvas.getContext('2d');
  if (bCtx) {
    const grad = bCtx.createLinearGradient(0, 0, 0, bodySize);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.6, '#fdfcf9');
    grad.addColorStop(1, '#f9f8f4');
    bCtx.fillStyle = grad;
    bCtx.fillRect(0, 0, bodySize, bodySize);

    bCtx.lineCap = 'round';
    for (let i = 0; i < 4200; i++) {
      const x = rand() * bodySize;
      const y = rand() * bodySize;
      const len = 8 + rand() * 18;
      const jitterX = (rand() - 0.5) * 5.5;
      const alpha = 0.05 + rand() * 0.09;
      bCtx.strokeStyle =
        rand() > 0.3
          ? `rgba(255, 255, 254, ${(alpha * 1.6).toFixed(3)})`
          : `rgba(235, 236, 240, ${alpha.toFixed(3)})`;
      bCtx.lineWidth = 0.9 + rand() * 1.4;
      bCtx.beginPath();
      bCtx.moveTo(x, y);
      bCtx.quadraticCurveTo(x + jitterX * 0.5, y + len * 0.5, x + jitterX, y + len);
      bCtx.stroke();
    }
  }

  // 2. Puppy Head Coat Texture (512x512): Clean snowy-white nape, throat, muzzle & center forehead blaze
  //    with classic symmetrical charcoal-grizzle eye/temple patches.
  const headSize = 512;
  const headCanvas = document.createElement('canvas');
  headCanvas.width = headSize;
  headCanvas.height = headSize;
  const hCtx = headCanvas.getContext('2d');
  if (hCtx) {
    const img = hCtx.createImageData(headSize, headSize);
    const data = img.data;

    for (let py = 0; py < headSize; py++) {
      const v = 1 - py / (headSize - 1); // 0 = nape, 0.50 = eyes/stop, 1.0 = nose tip
      for (let px = 0; px < headSize; px++) {
        const u = px / (headSize - 1);
        const angle = u * Math.PI * 2;
        const cosA = Math.cos(angle); // lateral X: +1 right, -1 left
        const sinA = Math.sin(angle); // vertical Y: +1 dorsal top, -1 ventral chin/throat
        const latAbs = Math.abs(cosA);

        let darkMask = 0;
        const furFeather =
          0.02 * Math.sin(latAbs * 24.0 + v * 18.0) +
          0.014 * Math.cos(sinA * 20.0 - v * 24.0);

        // Symmetrical Jack Russell puppy eye/temple patches — keeping nape, throat, muzzle & center blaze pure snowy white
        if (sinA > -0.08 && v > 0.25 && v < 0.61) {
          const eyeForwardPeak = 0.082 * Math.exp(-Math.pow((sinA - 0.28) / 0.28, 2));
          const cheekReach = 0.475 + eyeForwardPeak + furFeather;
          const frontFade = THREE.MathUtils.clamp((cheekReach - v) / 0.055, 0, 1);
          const napeFade = THREE.MathUtils.clamp((v - (0.285 + furFeather * 0.5)) / 0.055, 0, 1);
          const lowerCheekFade = THREE.MathUtils.clamp((sinA + 0.04 + furFeather * 0.4) / 0.12, 0, 1);

          let blazeWhiteness = 0;
          if (sinA > 0.1) {
            const bridgePinch = -0.05 * Math.exp(-Math.pow((v - 0.47) / 0.07, 2));
            const crownFlare = 0.12 * Math.exp(-Math.pow((v - 0.31) / 0.11, 2));
            const muzzleOpen = v > 0.48 ? Math.pow((v - 0.48) / 0.14, 1.3) * 0.46 : 0;
            const blazeHalfWidth = Math.max(0.095, 0.18 + bridgePinch + crownFlare + muzzleOpen);
            blazeWhiteness =
              1 - THREE.MathUtils.clamp((latAbs - blazeHalfWidth * 0.68) / (blazeHalfWidth * 0.55), 0, 1);
          }

          darkMask = frontFade * napeFade * lowerCheekFade * (1 - blazeWhiteness);
        }

        const grizzleWave = 0.5 + 0.5 * Math.sin(latAbs * 34.0 - v * 28.0 + sinA * 15.0);
        const darkR = 34 + grizzleWave * 24;
        const darkG = 36 + grizzleWave * 25;
        const darkB = 40 + grizzleWave * 27;

        const grain = (rand() - 0.5) * 10;
        const r = 255 * (1 - darkMask) + darkR * darkMask + grain * (0.14 + darkMask * 0.55);
        const g = 254 * (1 - darkMask) + darkG * darkMask + grain * (0.14 + darkMask * 0.55);
        const b = 251 * (1 - darkMask) + darkB * darkMask + grain * (0.14 + darkMask * 0.55);

        const idx = (py * headSize + px) * 4;
        data[idx] = Math.round(THREE.MathUtils.clamp(r, 0, 255));
        data[idx + 1] = Math.round(THREE.MathUtils.clamp(g, 0, 255));
        data[idx + 2] = Math.round(THREE.MathUtils.clamp(b, 0, 255));
        data[idx + 3] = 255;
      }
    }
    hCtx.putImageData(img, 0, 0);

    // Soft wirehair strokes blending the white blaze & muzzle into the charcoal-grizzle patches
    hCtx.lineCap = 'round';
    for (let i = 0; i < 6500; i++) {
      const u = rand();
      const v = rand();
      const px = u * headSize;
      const py = (1 - v) * headSize;
      const angle = u * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const latAbs = Math.abs(cosA);

      const inMaskZone = sinA > -0.02 && v > 0.31 && v < 0.54 && latAbs > 0.21;
      const onBlazeBorder = sinA > 0.15 && v > 0.28 && v < 0.54 && latAbs > 0.12 && latAbs < 0.34;
      const len = 6 + rand() * 13;
      const dirX = Math.sign(cosA || 1) * (2.5 + rand() * 5.0) + (rand() - 0.5) * 2.0;
      const dirY = (v > 0.5 ? 0.5 : 0.8) * len;

      if (onBlazeBorder && rand() < 0.65) {
        hCtx.strokeStyle = `rgba(253, 253, 254, ${(0.25 + rand() * 0.3).toFixed(3)})`;
        hCtx.lineWidth = 0.8 + rand() * 1.1;
      } else if (inMaskZone) {
        const roll = rand();
        if (roll > 0.7) {
          hCtx.strokeStyle = `rgba(224, 227, 232, ${(0.18 + rand() * 0.24).toFixed(3)})`;
        } else if (roll > 0.4) {
          hCtx.strokeStyle = `rgba(96, 101, 108, ${(0.2 + rand() * 0.24).toFixed(3)})`;
        } else {
          hCtx.strokeStyle = `rgba(24, 26, 30, ${(0.26 + rand() * 0.28).toFixed(3)})`;
        }
        hCtx.lineWidth = 0.75 + rand() * 1.1;
      } else {
        hCtx.strokeStyle = `rgba(255, 255, 254, ${(0.12 + rand() * 0.18).toFixed(3)})`;
        hCtx.lineWidth = 0.8 + rand() * 1.2;
      }
      hCtx.beginPath();
      hCtx.moveTo(px, py);
      hCtx.quadraticCurveTo(px + dirX * 0.5, py + dirY * 0.45, px + dirX, py + dirY);
      hCtx.stroke();
    }
  }

  // 3. Dark Charcoal Folded Puppy Ear Texture (256x256)
  const earSize = 256;
  const earCanvas = document.createElement('canvas');
  earCanvas.width = earSize;
  earCanvas.height = earSize;
  const eCtx = earCanvas.getContext('2d');
  if (eCtx) {
    const eGrad = eCtx.createLinearGradient(0, 0, 0, earSize);
    eGrad.addColorStop(0, '#202227');
    eGrad.addColorStop(0.55, '#2e3138');
    eGrad.addColorStop(1, '#444850');
    eCtx.fillStyle = eGrad;
    eCtx.fillRect(0, 0, earSize, earSize);

    eCtx.lineCap = 'round';
    for (let i = 0; i < 1600; i++) {
      const x = rand() * earSize;
      const y = rand() * earSize;
      const len = 6 + rand() * 13;
      const isSilver = rand() < (y > earSize * 0.58 ? 0.4 : 0.14);
      eCtx.strokeStyle = isSilver
        ? `rgba(228, 231, 236, ${(0.18 + rand() * 0.24).toFixed(3)})`
        : `rgba(18, 20, 24, ${(0.24 + rand() * 0.26).toFixed(3)})`;
      eCtx.lineWidth = 0.75 + rand() * 1.0;
      eCtx.beginPath();
      eCtx.moveTo(x, y);
      eCtx.lineTo(x + (rand() - 0.5) * 3.5, y - len);
      eCtx.stroke();
    }
  }

  // 4. Soulful Warm Chestnut-Walnut Puppy Eye Texture (256x256) matching Udo in Chess Angel's video
  const eyeSize = 256;
  const eyeCanvas = document.createElement('canvas');
  eyeCanvas.width = eyeSize;
  eyeCanvas.height = eyeSize;
  const eyCtx = eyeCanvas.getContext('2d');
  if (eyCtx) {
    const cx = eyeSize * 0.5;
    const cy = eyeSize * 0.5;

    // Soft warm-ivory to shadowed-taupe sclera rim (visible subtly at almond corners)
    const scleraGrad = eyCtx.createRadialGradient(cx, cy, eyeSize * 0.34, cx, cy, eyeSize * 0.54);
    scleraGrad.addColorStop(0.0, '#cfc3b6');
    scleraGrad.addColorStop(0.72, '#9a8a7d');
    scleraGrad.addColorStop(1.0, '#463a33');
    eyCtx.fillStyle = scleraGrad;
    eyCtx.fillRect(0, 0, eyeSize, eyeSize);

    // Crisp dark espresso limbal ring framing the iris
    eyCtx.fillStyle = '#1b0e07';
    eyCtx.beginPath();
    eyCtx.arc(cx, cy, eyeSize * 0.405, 0, Math.PI * 2);
    eyCtx.fill();

    // Warm chestnut-walnut canine iris (luminous amber-brown warmth so eyes never look like flat black buttons)
    const irisGrad = eyCtx.createRadialGradient(cx, cy + eyeSize * 0.04, eyeSize * 0.14, cx, cy, eyeSize * 0.385);
    irisGrad.addColorStop(0.0, '#361909');
    irisGrad.addColorStop(0.38, '#6e3a18');
    irisGrad.addColorStop(0.68, '#935224');
    irisGrad.addColorStop(0.88, '#5a2c11');
    irisGrad.addColorStop(1.0, '#1e0f07');
    eyCtx.fillStyle = irisGrad;
    eyCtx.beginPath();
    eyCtx.arc(cx, cy, eyeSize * 0.385, 0, Math.PI * 2);
    eyCtx.fill();

    // Subtle warm honey-amber lower-crescent optical refraction glow
    const lowerBounce = eyCtx.createRadialGradient(
      cx + eyeSize * 0.02,
      cy + eyeSize * 0.16,
      eyeSize * 0.02,
      cx,
      cy + eyeSize * 0.14,
      eyeSize * 0.24,
    );
    lowerBounce.addColorStop(0.0, 'rgba(208, 138, 66, 0.52)');
    lowerBounce.addColorStop(0.6, 'rgba(168, 96, 38, 0.24)');
    lowerBounce.addColorStop(1.0, 'rgba(120, 62, 22, 0)');
    eyCtx.fillStyle = lowerBounce;
    eyCtx.beginPath();
    eyCtx.arc(cx, cy, eyeSize * 0.37, 0, Math.PI * 2);
    eyCtx.fill();

    // Fine radial iris stroma fibers for lifelike canine iris depth
    eyCtx.save();
    eyCtx.beginPath();
    eyCtx.arc(cx, cy, eyeSize * 0.375, 0, Math.PI * 2);
    eyCtx.clip();
    for (let f = 0; f < 56; f++) {
      const a = (f / 56) * Math.PI * 2 + (rand() - 0.5) * 0.06;
      const r0 = eyeSize * (0.16 + rand() * 0.04);
      const r1 = eyeSize * (0.33 + rand() * 0.045);
      eyCtx.strokeStyle =
        f % 2 === 0
          ? `rgba(186, 118, 56, ${(0.18 + rand() * 0.16).toFixed(3)})`
          : `rgba(42, 18, 7, ${(0.22 + rand() * 0.18).toFixed(3)})`;
      eyCtx.lineWidth = 1.1 + rand() * 1.3;
      eyCtx.beginPath();
      eyCtx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      eyCtx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      eyCtx.stroke();
    }
    eyCtx.restore();

    // Deep velvety pupil with a soft anatomical collarette edge
    const pupilGrad = eyCtx.createRadialGradient(cx, cy, 0, cx, cy, eyeSize * 0.195);
    pupilGrad.addColorStop(0.0, '#040304');
    pupilGrad.addColorStop(0.82, '#070506');
    pupilGrad.addColorStop(1.0, 'rgba(26, 12, 6, 0)');
    eyCtx.fillStyle = pupilGrad;
    eyCtx.beginPath();
    eyCtx.arc(cx, cy, eyeSize * 0.195, 0, Math.PI * 2);
    eyCtx.fill();

    // Soft upper-eyelid shadow cast across the top third of the eye for natural hooded warmth
    const lidShadow = eyCtx.createLinearGradient(0, cy - eyeSize * 0.42, 0, cy + eyeSize * 0.04);
    lidShadow.addColorStop(0.0, 'rgba(10, 7, 6, 0.72)');
    lidShadow.addColorStop(0.45, 'rgba(14, 9, 7, 0.36)');
    lidShadow.addColorStop(1.0, 'rgba(14, 9, 7, 0)');
    eyCtx.fillStyle = lidShadow;
    eyCtx.fillRect(0, 0, eyeSize, eyeSize * 0.62);

    // Subtle painted wet-cornea reflection tucked naturally near upper-left margin
    const softSpec = eyCtx.createRadialGradient(
      cx - eyeSize * 0.1,
      cy - eyeSize * 0.09,
      1,
      cx - eyeSize * 0.1,
      cy - eyeSize * 0.09,
      eyeSize * 0.055,
    );
    softSpec.addColorStop(0.0, 'rgba(255, 252, 246, 0.92)');
    softSpec.addColorStop(0.48, 'rgba(255, 248, 236, 0.42)');
    softSpec.addColorStop(1.0, 'rgba(255, 248, 236, 0)');
    eyCtx.fillStyle = softSpec;
    eyCtx.beginPath();
    eyCtx.arc(cx - eyeSize * 0.1, cy - eyeSize * 0.09, eyeSize * 0.055, 0, Math.PI * 2);
    eyCtx.fill();
  }

  // 5. Soft Fluffy Fur Bump Map (256x256, linear data)
  const bumpSize = 256;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bumpSize;
  bumpCanvas.height = bumpSize;
  const bumpCtx = bumpCanvas.getContext('2d');
  if (bumpCtx) {
    bumpCtx.fillStyle = '#808080';
    bumpCtx.fillRect(0, 0, bumpSize, bumpSize);
    bumpCtx.lineCap = 'round';
    for (let i = 0; i < 3600; i++) {
      const x = rand() * bumpSize;
      const y = rand() * bumpSize;
      const len = 5 + rand() * 11;
      const shade = Math.round(78 + rand() * 112);
      bumpCtx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, 0.44)`;
      bumpCtx.lineWidth = 0.85 + rand() * 1.1;
      bumpCtx.beginPath();
      bumpCtx.moveTo(x, y);
      bumpCtx.lineTo(x + (rand() - 0.5) * 3.5, y + len);
      bumpCtx.stroke();
    }
  }

  // 6. Soft Fur Roughness Map (256x256, linear data)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = bumpSize;
  roughCanvas.height = bumpSize;
  const rCtx = roughCanvas.getContext('2d');
  if (rCtx) {
    rCtx.fillStyle = '#e4e4e4';
    rCtx.fillRect(0, 0, bumpSize, bumpSize);
    for (let i = 0; i < 1800; i++) {
      const x = rand() * bumpSize;
      const y = rand() * bumpSize;
      const len = 6 + rand() * 12;
      const val = Math.round(212 + rand() * 38);
      rCtx.strokeStyle = `rgba(${val}, ${val}, ${val}, 0.32)`;
      rCtx.lineWidth = 0.9 + rand() * 1.1;
      rCtx.beginPath();
      rCtx.moveTo(x, y);
      rCtx.lineTo(x + (rand() - 0.5) * 3.0, y + len);
      rCtx.stroke();
    }
  }

  // 7. Grounded Contact Shadow (128x128)
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 128;
  shadowCanvas.height = 128;
  const sCtx = shadowCanvas.getContext('2d');
  if (sCtx) {
    const sGrad = sCtx.createRadialGradient(64, 64, 6, 64, 64, 58);
    sGrad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
    sGrad.addColorStop(0.56, 'rgba(0, 0, 0, 0.22)');
    sGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, 128, 128);
  }

  // 8. Magical 4-Point Star Glint Sparkle Texture (128x128)
  const starCanvas = document.createElement('canvas');
  starCanvas.width = 128;
  starCanvas.height = 128;
  const stCtx = starCanvas.getContext('2d');
  if (stCtx) {
    stCtx.clearRect(0, 0, 128, 128);
    const haloGrad = stCtx.createRadialGradient(64, 64, 0, 64, 64, 58);
    haloGrad.addColorStop(0, 'rgba(255, 253, 232, 0.92)');
    haloGrad.addColorStop(0.15, 'rgba(255, 235, 140, 0.62)');
    haloGrad.addColorStop(0.38, 'rgba(248, 190, 58, 0.22)');
    haloGrad.addColorStop(0.7, 'rgba(236, 160, 32, 0.05)');
    haloGrad.addColorStop(1, 'rgba(236, 160, 32, 0)');
    stCtx.fillStyle = haloGrad;
    stCtx.fillRect(0, 0, 128, 128);

    const drawStarRay = (angleRad: number, lengthPx: number, baseHalfWidth: number, peakAlpha: number) => {
      stCtx.save();
      stCtx.translate(64, 64);
      stCtx.rotate(angleRad);
      const rayGrad = stCtx.createRadialGradient(0, 0, 0, 0, 0, lengthPx);
      rayGrad.addColorStop(0, `rgba(255, 255, 248, ${peakAlpha})`);
      rayGrad.addColorStop(0.24, `rgba(255, 244, 182, ${(peakAlpha * 0.92).toFixed(3)})`);
      rayGrad.addColorStop(0.58, `rgba(255, 214, 96, ${(peakAlpha * 0.46).toFixed(3)})`);
      rayGrad.addColorStop(1, 'rgba(255, 188, 56, 0)');
      stCtx.fillStyle = rayGrad;
      stCtx.beginPath();
      stCtx.moveTo(0, -baseHalfWidth);
      stCtx.quadraticCurveTo(lengthPx * 0.16, -baseHalfWidth * 0.24, lengthPx, 0);
      stCtx.quadraticCurveTo(lengthPx * 0.16, baseHalfWidth * 0.24, 0, baseHalfWidth);
      stCtx.closePath();
      stCtx.fill();
      stCtx.restore();
    };

    for (let k = 0; k < 4; k++) {
      drawStarRay(k * (Math.PI * 0.5), 60, 4.3, 1.0);
      drawStarRay(k * (Math.PI * 0.5) + Math.PI * 0.25, 24, 2.0, 0.78);
    }

    const coreGrad = stCtx.createRadialGradient(64, 64, 0, 64, 64, 9);
    coreGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    coreGrad.addColorStop(0.46, 'rgba(255, 250, 214, 0.94)');
    coreGrad.addColorStop(1, 'rgba(255, 232, 138, 0)');
    stCtx.fillStyle = coreGrad;
    stCtx.beginPath();
    stCtx.arc(64, 64, 9, 0, Math.PI * 2);
    stCtx.fill();
  }

  // 9. Luminous Golden Fairy-Dust Bokeh Mote Texture (64x64)
  const moteCanvas = document.createElement('canvas');
  moteCanvas.width = 64;
  moteCanvas.height = 64;
  const mCtx = moteCanvas.getContext('2d');
  if (mCtx) {
    mCtx.clearRect(0, 0, 64, 64);
    const moteGrad = mCtx.createRadialGradient(32, 32, 0, 32, 32, 30);
    moteGrad.addColorStop(0, 'rgba(255, 255, 246, 1)');
    moteGrad.addColorStop(0.22, 'rgba(255, 240, 162, 0.92)');
    moteGrad.addColorStop(0.54, 'rgba(248, 194, 64, 0.4)');
    moteGrad.addColorStop(0.84, 'rgba(236, 158, 30, 0.08)');
    moteGrad.addColorStop(1, 'rgba(236, 158, 30, 0)');
    mCtx.fillStyle = moteGrad;
    mCtx.fillRect(0, 0, 64, 64);
  }

  const bodyColorMap = new THREE.CanvasTexture(bodyCanvas);
  bodyColorMap.colorSpace = THREE.SRGBColorSpace;
  bodyColorMap.wrapS = THREE.RepeatWrapping;
  bodyColorMap.wrapT = THREE.ClampToEdgeWrapping;
  bodyColorMap.anisotropy = 4;

  const headColorMap = new THREE.CanvasTexture(headCanvas);
  headColorMap.colorSpace = THREE.SRGBColorSpace;
  headColorMap.wrapS = THREE.RepeatWrapping;
  headColorMap.wrapT = THREE.ClampToEdgeWrapping;
  headColorMap.anisotropy = 4;

  const earColorMap = new THREE.CanvasTexture(earCanvas);
  earColorMap.colorSpace = THREE.SRGBColorSpace;
  earColorMap.wrapS = THREE.ClampToEdgeWrapping;
  earColorMap.wrapT = THREE.ClampToEdgeWrapping;
  earColorMap.anisotropy = 4;

  const eyeColorMap = new THREE.CanvasTexture(eyeCanvas);
  eyeColorMap.colorSpace = THREE.SRGBColorSpace;
  eyeColorMap.wrapS = THREE.ClampToEdgeWrapping;
  eyeColorMap.wrapT = THREE.ClampToEdgeWrapping;
  eyeColorMap.anisotropy = 4;

  const wireBumpMap = new THREE.CanvasTexture(bumpCanvas);
  wireBumpMap.wrapS = THREE.RepeatWrapping;
  wireBumpMap.wrapT = THREE.RepeatWrapping;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const shadowMap = new THREE.CanvasTexture(shadowCanvas);
  shadowMap.colorSpace = THREE.SRGBColorSpace;

  const sparkleStarMap = new THREE.CanvasTexture(starCanvas);
  sparkleStarMap.colorSpace = THREE.SRGBColorSpace;

  const sparkleMoteMap = new THREE.CanvasTexture(moteCanvas);
  sparkleMoteMap.colorSpace = THREE.SRGBColorSpace;

  cachedUdoTextures = {
    bodyColorMap,
    headColorMap,
    earColorMap,
    eyeColorMap,
    wireBumpMap,
    roughnessMap,
    shadowMap,
    sparkleStarMap,
    sparkleMoteMap,
  };
  return cachedUdoTextures;
}

/**
 * Sculpts Udo's compact, plush, smooth snowy-white Jack Russell puppy torso
 * without stuck-on flank blisters so directional 3D lighting shades cleanly.
 */
function createPuppyBodyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 40, 30);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  const halfLen = 0.49;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i); // -1 (rump) .. +1 (front chest)
    const sz = pos.getZ(i);

    const t = sy;
    const vNorm = (t + 1) * 0.5;
    const radial = Math.sqrt(sx * sx + sz * sz);
    const angle = Math.atan2(-sz, sx);
    const cosA = radial > 1e-5 ? sx / radial : 0;
    const sinA = radial > 1e-5 ? -sz / radial : 0;

    // Plump puppy chest & rounded puppy rump with gentle waist taper
    const ribWidth =
      0.222 *
      (1.0 +
        0.14 * Math.exp(-Math.pow((t - 0.34) / 0.46, 2)) -
        0.05 * Math.exp(-Math.pow((t + 0.14) / 0.38, 2)) +
        0.08 * Math.exp(-Math.pow((t + 0.54) / 0.36, 2)));

    const topHeight =
      0.202 *
      (1.0 +
        0.11 * Math.exp(-Math.pow((t - 0.44) / 0.42, 2)) +
        0.04 * Math.exp(-Math.pow((t + 0.5) / 0.36, 2)));

    const bellyDepth =
      0.208 *
      (1.0 +
        0.18 * Math.exp(-Math.pow((t - 0.36) / 0.45, 2)) -
        0.16 * Math.exp(-Math.pow((t + 0.36) / 0.42, 2)));

    const softFluff =
      1.0 + 0.012 * Math.sin(t * 14.0 + Math.abs(cosA) * 4.0) * (1 - t * t);

    const x = cosA * radial * ribWidth * softFluff;
    const y = (sinA >= 0 ? sinA * topHeight : sinA * bellyDepth) * radial * softFluff;
    const z = t * halfLen;

    pos.setXYZ(i, x, y, z);

    let uNorm = angle / (Math.PI * 2);
    if (uNorm < 0) uNorm += 1;
    uv.setXY(i, uNorm, vNorm);
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts Udo's adorable rounded Jack Russell Terrier puppy head & fluffy snowy-white muzzle
 * (clean integrated whisker/muzzle fullness — no drooping tubes or torus lip rings).
 */
function createPuppyHeadGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 48, 36);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i); // -1 (nape) .. +1 (snout tip)
    const sz = pos.getZ(i);

    const t = sy;
    const vNorm = (t + 1) * 0.5;
    const radial = Math.sqrt(sx * sx + sz * sz);
    const angle = Math.atan2(-sz, sx);
    const cosA = radial > 1e-5 ? sx / radial : 0;
    const sinA = radial > 1e-5 ? -sz / radial : 0;
    const absCos = Math.abs(cosA);

    const stopStep = 0.5 * (1 - Math.tanh((t - 0.02) * 5.2));

    // Cute rounded fluffy puppy muzzle puff
    const muzzleFluff =
      0.038 *
      Math.exp(-Math.pow((t - 0.48) / 0.36, 2)) *
      Math.exp(-Math.pow((sinA + 0.14) / 0.56, 2)) *
      (0.55 + 0.45 * absCos);

    const cheekFluff =
      0.024 *
      Math.exp(-Math.pow((t + 0.06) / 0.34, 2)) *
      Math.exp(-Math.pow((sinA + 0.1) / 0.5, 2)) *
      absCos;

    const eyeSocket =
      -0.023 *
      Math.exp(-Math.pow((t - 0.04) / 0.14, 2)) *
      Math.exp(-Math.pow((sinA - 0.30) / 0.19, 2)) *
      Math.exp(-Math.pow((absCos - 0.52) / 0.22, 2));

    const browRidge =
      0.022 *
      Math.exp(-Math.pow((t - 0.02) / 0.19, 2)) *
      Math.exp(-Math.pow((sinA - 0.60) / 0.20, 2)) *
      Math.exp(-Math.pow((absCos - 0.46) / 0.30, 2));

    const muzzleEndRound = t > 0.68 ? 1.0 - 0.19 * Math.pow((t - 0.68) / 0.32, 1.8) : 1.0;
    const widthProfile =
      (0.158 + 0.088 * stopStep) * muzzleEndRound + muzzleFluff + cheekFluff + eyeSocket;
    const topProfile = (0.124 + 0.098 * stopStep) * muzzleEndRound + browRidge + eyeSocket * 0.35;
    const botProfile = (0.122 + 0.042 * stopStep) * muzzleEndRound + muzzleFluff * 0.48;

    const x = cosA * radial * widthProfile;
    let y = (sinA >= 0 ? sinA * topProfile : sinA * botProfile) * radial;
    y += 0.036 * stopStep - (1 - stopStep) * 0.018;

    const z = (t >= 0 ? t * 0.278 : t * 0.24) + muzzleFluff * 0.18;
    pos.setXYZ(i, x, y, z);

    let uNorm = angle / (Math.PI * 2);
    if (uNorm < 0) uNorm += 1;
    uv.setXY(i, uNorm, THREE.MathUtils.clamp(vNorm, 0.01, 0.99));
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts Udo's cute high-set folded V-shaped terrier puppy button ear.
 */
function createPuppyButtonEarGeometry(side: number): THREE.BufferGeometry {
  const spineCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 0),
    new THREE.Vector3(side * 0.044, 0.048, 0.016),
    new THREE.Vector3(side * 0.094, 0.032, 0.054),
    new THREE.Vector3(side * 0.124, -0.044, 0.088),
    new THREE.Vector3(side * 0.118, -0.126, 0.106),
  ]);

  const lenSegs = 20;
  const ringSegs = 14;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const pt = new THREE.Vector3();
  const tan = new THREE.Vector3();
  const chordDir = new THREE.Vector3();
  const thickDir = new THREE.Vector3();
  const outwardHint = new THREE.Vector3();
  const v = new THREE.Vector3();

  for (let i = 0; i <= lenSegs; i++) {
    const s = i / lenSegs;
    spineCurve.getPointAt(s, pt);
    spineCurve.getTangentAt(s, tan).normalize();

    outwardHint.set(side * 0.68, 0.28 * (1 - s), 0.72).normalize();
    chordDir.crossVectors(outwardHint, tan);
    if (chordDir.lengthSq() < 1e-4) chordDir.set(-side * 0.5, 0, 0.86);
    chordDir.normalize();
    thickDir.crossVectors(tan, chordDir).normalize();
    if (thickDir.dot(outwardHint) < 0) {
      thickDir.negate();
      chordDir.negate();
    }

    const tipTaper =
      s < 0.06
        ? Math.sin((s / 0.06) * Math.PI * 0.5)
        : s > 0.86
          ? Math.cos(((s - 0.86) / 0.14) * Math.PI * 0.5) * 0.85 + 0.15 * (1 - s)
          : 1.0;
    const vTriangleProfile =
      s < 0.32
        ? 0.052 + 0.044 * Math.sin((s / 0.32) * Math.PI * 0.5)
        : 0.096 * Math.pow(1 - (s - 0.32) / 0.68, 0.82) + 0.012 * (1 - s);
    const flapHalfWidth = Math.max(0.008, vTriangleProfile * Math.max(0.1, tipTaper));
    const flapHalfThick = Math.max(0.004, (0.017 * (1 - 0.52 * s) + 0.0045) * Math.max(0.12, tipTaper));

    for (let j = 0; j <= ringSegs; j++) {
      const uRing = j / ringSegs;
      const theta = uRing * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const cupOffset = -0.009 * (1 - sinT * sinT) * Math.sin(s * Math.PI);
      const foldCrestLift = 0.008 * Math.exp(-Math.pow((s - 0.3) / 0.11, 2)) * Math.max(0, cosT);

      v.copy(pt)
        .addScaledVector(thickDir, cosT * flapHalfThick + cupOffset + foldCrestLift)
        .addScaledVector(chordDir, sinT * flapHalfWidth);
      positions.push(v.x, v.y, v.z);
      uvs.push(uRing, s);
    }
  }

  const rowStride = ringSegs + 1;
  const midI = Math.floor(lenSegs * 0.5);
  const a0 = midI * rowStride;
  const b0 = a0 + 1;
  const c0 = a0 + rowStride;
  const pA = new THREE.Vector3(positions[a0 * 3], positions[a0 * 3 + 1], positions[a0 * 3 + 2]);
  const pB = new THREE.Vector3(positions[b0 * 3], positions[b0 * 3 + 1], positions[b0 * 3 + 2]);
  const pC = new THREE.Vector3(positions[c0 * 3], positions[c0 * 3 + 1], positions[c0 * 3 + 2]);
  spineCurve.getPointAt(midI / lenSegs, pt);
  const testNorm = new THREE.Vector3().subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
  const radialOut = new THREE.Vector3().subVectors(pA, pt);
  const flipWinding = testNorm.dot(radialOut) < 0;

  for (let i = 0; i < lenSegs; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * rowStride + j;
      const b = a + 1;
      const c = a + rowStride;
      const d = c + 1;
      if (flipWinding) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createPuppyEyeGeometry(radius: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(radius, 24, 18);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) / radius;
    const y = pos.getY(i) / radius;
    const z = pos.getZ(i) / radius;
    if (z >= 0) {
      uv.setXY(i, 0.5 + x * 0.46, 0.5 + y * 0.46);
    } else {
      uv.setXY(i, 0.04, 0.04);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Sculpts a fitted canine almond eyelid shell (upper hooded lid or lower cradling rim)
 * hugging Udo's eyeball smoothly from inner tear-duct corner (`u = -1`) to outer corner (`u = +1`).
 */
function createAlmondEyelidGeometry(
  eyeRadius: number,
  isUpper: boolean,
  side: number,
): THREE.BufferGeometry {
  const segU = 18;
  const segV = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = lid margin hugging cornea, 1 = outer base blending into socket fur
    for (let iu = 0; iu <= segU; iu++) {
      const u = (iu / segU) * 2 - 1; // -1 = inner medial corner (toward nose), +1 = outer lateral corner
      const arch = Math.max(0, 1 - u * u);
      const cornerPinch = Math.pow(arch, 0.72);

      // Horizontal sweep from medial canthus to lateral canthus (slightly wider at outer edge of hood)
      const thetaSpan = 0.88 + v * 0.24;
      const theta = side * u * thetaSpan;

      // Almond aperture margin: softly hooded upper lid, gently cradling lower lid, slight medial drop
      const innerCornerTilt = u * 0.075 - 0.03;
      const phiMargin = isUpper
        ? 0.04 + 0.34 * cornerPinch + innerCornerTilt
        : -0.05 - 0.30 * cornerPinch + innerCornerTilt * 0.8;

      const wrapSpan = isUpper
        ? 0.58 * (0.42 + 0.58 * arch)
        : -0.44 * (0.40 + 0.60 * arch);
      const phi = THREE.MathUtils.clamp(phiMargin + v * wrapSpan, -Math.PI * 0.46, Math.PI * 0.46);

      // Gently rolled eyelid margin right near v ≈ 0.18, tucking flush into skull fur at v = 1
      const lidRoll = Math.sin(Math.pow(v, 0.58) * Math.PI) * (isUpper ? 0.0056 : 0.0042);
      const r = eyeRadius + 0.0018 + lidRoll - v * v * 0.0034;

      const x = Math.cos(phi) * Math.sin(theta) * r * 1.03;
      const y = Math.sin(phi) * r * 0.96;
      const z = Math.cos(phi) * Math.cos(theta) * r * 0.89;

      positions.push(x, y, z);
      uvs.push(iu / segU, v);
    }
  }

  // Determine triangle winding so normals always point outward away from eyeball center
  const stride = segU + 1;
  const midRow = Math.floor(segV * 0.4);
  const midCol = Math.floor(segU * 0.5);
  const iA = midRow * stride + midCol;
  const iB = iA + 1;
  const iC = iA + stride;
  const pA = new THREE.Vector3(positions[iA * 3], positions[iA * 3 + 1], positions[iA * 3 + 2]);
  const pB = new THREE.Vector3(positions[iB * 3], positions[iB * 3 + 1], positions[iB * 3 + 2]);
  const pC = new THREE.Vector3(positions[iC * 3], positions[iC * 3 + 1], positions[iC * 3 + 2]);
  const nTest = new THREE.Vector3().subVectors(pB, pA).cross(new THREE.Vector3().subVectors(pC, pA));
  const flip = nTest.dot(pA) < 0;

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * stride + iu;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (flip) {
        indices.push(a, c, b, b, c, d);
      } else {
        indices.push(a, b, c, b, d, c);
      }
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function createSculptedFurLockGeometry(
  rx: number,
  ry: number,
  rz: number,
  tipTaper = 0.28,
  curveBackZ = 0.0,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 14, 12);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);

    const u = (sy + 1) * 0.5;
    const profile =
      THREE.MathUtils.lerp(1.0, tipTaper, Math.pow(u, 1.35)) * (1.0 + 0.12 * Math.sin(u * Math.PI));
    const x = sx * rx * profile;
    const y = sy * ry;
    const z = sz * rz * profile + curveBackZ * u * u;
    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createPuppyNoseGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 22, 18);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);

    const triWidth = sy > 0 ? 1.22 + sy * 0.04 : 1.22 + sy * 0.42;
    const topFlat = sy > 0.32 ? -0.14 * (sy - 0.32) : 0;
    const nostrilDimple =
      sz > 0.24
        ? -0.16 *
          Math.exp(-Math.pow((Math.abs(sx) - 0.45) / 0.22, 2)) *
          Math.exp(-Math.pow((sy + 0.04) / 0.25, 2)) *
          sz
        : 0;

    const x = sx * 0.052 * triWidth;
    const y = sy * 0.041 + topFlat * 0.041;
    const z = sz * 0.043 + nostrilDimple * 0.03;
    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createFlushEyeGlintGeometry(eyeRadius: number, angularRadius: number): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(
    eyeRadius + 0.0015,
    12,
    8,
    0,
    Math.PI * 2,
    0,
    angularRadius,
  );
  geo.rotateX(Math.PI / 2);
  return geo;
}

function createSculptedTongueGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 14, 10);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);

    const u = (sz + 1) * 0.5;
    const width = 0.038 * (0.78 + 0.24 * Math.sin(u * Math.PI));
    const curlDown = -0.026 * u * u;
    const centerGroove = sy > 0 ? -0.004 * Math.exp(-Math.pow(sx / 0.28, 2)) : 0;

    const x = sx * width;
    const y = sy * 0.013 + curlDown + centerGroove;
    const z = u * 0.098;
    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts Udo's cheerful, perky, pure snowy-white fluffy terrier puppy tail.
 */
function createPuppyTailGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 18, 14);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);

    const u = (sy + 1) * 0.5;
    const radius = 0.056 * (1 - 0.68 * Math.pow(u, 1.35)) * (1 + 0.16 * Math.sin(u * Math.PI));
    const underFeather = sz < 0 ? 1 + 0.22 * Math.sin(u * Math.PI) * (-sz) : 1;
    const x = sx * radius;
    const y = u * 0.215 + u * u * 0.038;
    const z = sz * radius * underFeather - u * 0.165;
    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

function createSculptedLegSegmentGeometry(
  rxTop: number,
  rxBot: number,
  length: number,
  featherBack: number,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 16, 14);
  const pos = geo.attributes.position;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);

    const u = (1 - sy) * 0.5;
    const r = THREE.MathUtils.lerp(rxTop, rxBot, Math.pow(u, 0.85));
    const rearFluff = sz < 0 ? 1 + featherBack * Math.sin(u * Math.PI) * (-sz) : 1;
    const x = sx * r;
    const y = sy * (length * 0.5);
    const z = sz * r * 1.08 * rearFluff;
    pos.setXYZ(i, x, y, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

interface TerrierLegRig {
  hip: THREE.Group;
  shin: THREE.Group;
}

interface DustPuff {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  life: number;
  active: boolean;
}

interface LaunchSparkleParticle {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  life: number;
  baseScale: number;
  roll: number;
  spinSpeed: number;
  twinklePhase: number;
  twinkleFreq: number;
  swirlFreq: number;
  colorR: number;
  colorG: number;
  colorB: number;
  active: boolean;
}

/**
 * Procedural 3D Fluffy White Jack Russell Terrier Puppy (Udo):
 * - Clean snowy-white fluffy puppy torso, neck, throat, chest, legs, paws, and perky wagging tail
 * - Symmetrical charcoal-grizzle eye/ear patches with snowy-white forehead blaze & rounded white puppy muzzle
 * - Bouncy, joyful puppy bounding scamper across the 3D chessboard
 */
export class WildDogActor {
  public readonly root = new THREE.Group();
  public readonly dustGroup = new THREE.Group();

  private readonly bodyPivot = new THREE.Group();
  private readonly headPivot = new THREE.Group();
  private readonly jawPivot = new THREE.Group();
  private readonly tongueMesh: THREE.Mesh;
  private readonly earLeftPivot = new THREE.Group();
  private readonly earRightPivot = new THREE.Group();
  private readonly tailPivot = new THREE.Group();
  private readonly legFL: TerrierLegRig;
  private readonly legFR: TerrierLegRig;
  private readonly legBL: TerrierLegRig;
  private readonly legBR: TerrierLegRig;
  private readonly shadowMesh: THREE.Mesh;
  private readonly shadowMat: THREE.MeshBasicMaterial;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly dustPuffs: DustPuff[] = [];
  private dustSpawnAccum = 0;

  private readonly sparkleStarMesh: THREE.InstancedMesh;
  private readonly sparkleMoteMesh: THREE.InstancedMesh;
  private readonly sparkleStars: LaunchSparkleParticle[] = [];
  private readonly sparkleMotes: LaunchSparkleParticle[] = [];
  private sparkleTrailWindowSec = 0;
  private sparkleStarAccum = 0;
  private sparkleMoteAccum = 0;
  private sparklesDirty = false;
  private readonly launchForward = new THREE.Vector3(-1, 0, 0);

  constructor(enableShadows: boolean) {
    this.root.name = 'UdoFluffyPuppyActor';

    const tex = getUdoTextures();

    const makeFurMaterial = (opts: {
      map?: THREE.Texture;
      emissiveMap?: THREE.Texture;
      color: number;
      emissive: number;
      emissiveIntensity: number;
      bumpScale: number;
      roughness: number;
      sheenColor: number;
      useRoughMap?: boolean;
    }): THREE.Material => {
      if (IS_MOBILE_DEVICE) {
        return this.trackMat(
          new THREE.MeshStandardMaterial({
            map: opts.map,
            emissiveMap: opts.emissiveMap,
            bumpMap: tex.wireBumpMap,
            bumpScale: opts.bumpScale,
            roughnessMap: opts.useRoughMap ? tex.roughnessMap : undefined,
            color: opts.color,
            emissive: opts.emissive,
            emissiveIntensity: opts.emissiveIntensity,
            roughness: opts.roughness,
            metalness: 0.0,
          }),
        );
      }
      return this.trackMat(
        new THREE.MeshPhysicalMaterial({
          map: opts.map,
          emissiveMap: opts.emissiveMap,
          bumpMap: tex.wireBumpMap,
          bumpScale: opts.bumpScale,
          roughnessMap: opts.useRoughMap ? tex.roughnessMap : undefined,
          color: opts.color,
          emissive: opts.emissive,
          emissiveIntensity: opts.emissiveIntensity,
          roughness: opts.roughness,
          metalness: 0.0,
          sheen: 0.55,
          sheenRoughness: 0.78,
          sheenColor: new THREE.Color(opts.sheenColor),
        }),
      );
    };

    const bodyCoatMat = makeFurMaterial({
      map: tex.bodyColorMap,
      emissiveMap: tex.bodyColorMap,
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.22,
      bumpScale: 0.014,
      roughness: 0.88,
      sheenColor: 0xffffff,
      useRoughMap: true,
    });

    const headCoatMat = makeFurMaterial({
      map: tex.headColorMap,
      emissiveMap: tex.headColorMap,
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.22,
      bumpScale: 0.015,
      roughness: 0.88,
      sheenColor: 0xffffff,
      useRoughMap: true,
    });

    const earMat = makeFurMaterial({
      map: tex.earColorMap,
      color: 0xffffff,
      emissive: 0x0d0e10,
      emissiveIntensity: 0.1,
      bumpScale: 0.013,
      roughness: 0.85,
      sheenColor: 0xb8bec8,
      useRoughMap: true,
    });

    const noseMat = this.trackMat(
      IS_MOBILE_DEVICE
        ? new THREE.MeshStandardMaterial({
            color: 0x111214,
            emissive: 0x050507,
            emissiveIntensity: 0.06,
            roughness: 0.18,
            metalness: 0.04,
          })
        : new THREE.MeshPhysicalMaterial({
            color: 0x111214,
            emissive: 0x050507,
            emissiveIntensity: 0.06,
            roughness: 0.13,
            metalness: 0.04,
            clearcoat: 1.0,
            clearcoatRoughness: 0.09,
          }),
    );

    const eyeIrisMat = this.trackMat(
      IS_MOBILE_DEVICE
        ? new THREE.MeshStandardMaterial({
            map: tex.eyeColorMap,
            emissiveMap: tex.eyeColorMap,
            color: 0xffffff,
            emissive: 0xffffff,
            emissiveIntensity: 0.28,
            roughness: 0.06,
            metalness: 0.02,
          })
        : new THREE.MeshPhysicalMaterial({
            map: tex.eyeColorMap,
            emissiveMap: tex.eyeColorMap,
            color: 0xffffff,
            emissive: 0xffffff,
            emissiveIntensity: 0.26,
            roughness: 0.04,
            metalness: 0.02,
            clearcoat: 1.0,
            clearcoatRoughness: 0.03,
            reflectivity: 1.0,
            ior: 1.48,
          }),
    );

    const eyelidRimMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x221c1a,
        emissive: 0x090706,
        emissiveIntensity: 0.08,
        roughness: 0.64,
        metalness: 0.0,
      }),
    );

    const eyeCatchlightMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfffaf2,
        transparent: true,
        opacity: 0.78,
      }),
    );

    const mouthInnerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x3b171e,
        roughness: 0.58,
        metalness: 0.0,
      }),
    );

    const tongueMat = this.trackMat(
      IS_MOBILE_DEVICE
        ? new THREE.MeshStandardMaterial({
            color: 0xf07f93,
            emissive: 0x3a1019,
            emissiveIntensity: 0.16,
            roughness: 0.3,
            metalness: 0.0,
          })
        : new THREE.MeshPhysicalMaterial({
            color: 0xf07f93,
            emissive: 0x3a1019,
            emissiveIntensity: 0.16,
            roughness: 0.26,
            metalness: 0.0,
            clearcoat: 0.48,
            clearcoatRoughness: 0.22,
          }),
    );

    const pawPadMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: 0x2c2b2e,
        roughness: 0.58,
        metalness: 0.02,
      }),
    );

    const makeMesh = (
      geo: THREE.BufferGeometry,
      mat: THREE.Material,
      cast = enableShadows,
    ): THREE.Mesh => {
      this.geometries.push(geo);
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = cast;
      m.receiveShadow = false;
      return m;
    };

    // Ground contact shadow
    const shadowGeo = this.trackGeo(new THREE.PlaneGeometry(1.06, 1.84));
    this.shadowMat = new THREE.MeshBasicMaterial({
      map: tex.shadowMap,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.materials.push(this.shadowMat);
    this.shadowMesh = new THREE.Mesh(shadowGeo, this.shadowMat);
    this.shadowMesh.rotation.x = -Math.PI / 2;
    this.shadowMesh.position.set(0, 0.015, 0.02);
    this.root.add(this.shadowMesh);

    // Compact puppy stance (paws rest flush at y = 0)
    this.bodyPivot.position.set(0, 0.56, 0);
    this.root.add(this.bodyPivot);

    // 1. Clean snowy-white fluffy puppy torso + snowy-white neck & soft chest ruff
    const torsoMesh = makeMesh(createPuppyBodyGeometry(), bodyCoatMat);
    torsoMesh.position.set(0, 0.012, -0.015);
    this.bodyPivot.add(torsoMesh);

    const neckColumn = makeMesh(
      createSculptedLegSegmentGeometry(0.168, 0.198, 0.26, 0.2),
      bodyCoatMat,
    );
    neckColumn.rotation.x = 0.48;
    neckColumn.position.set(0, 0.142, 0.372);
    this.bodyPivot.add(neckColumn);

    const chestRuff = makeMesh(
      createSculptedFurLockGeometry(0.135, 0.138, 0.118, 0.52, -0.018),
      bodyCoatMat,
    );
    chestRuff.position.set(0, 0.024, 0.435);
    chestRuff.rotation.x = 0.36;
    this.bodyPivot.add(chestRuff);

    // 2. Cute Puppy Head — playful proportions, charcoal-grizzle eye patches, clean white muzzle
    this.headPivot.position.set(0, 0.278, 0.44);
    this.headPivot.scale.setScalar(1.14);
    this.bodyPivot.add(this.headPivot);

    const headMesh = makeMesh(createPuppyHeadGeometry(), headCoatMat);
    headMesh.position.set(0, 0.018, 0.042);
    this.headPivot.add(headMesh);

    // Soft rounded snowy-white muzzle whisker cushions integrated cleanly beside the nose
    const sharedMuzzleCushionGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.078, 0.064, 0.092, 0.68, -0.01),
    );
    for (const side of [-1, 1]) {
      const muzzleCushion = new THREE.Mesh(sharedMuzzleCushionGeo, bodyCoatMat);
      muzzleCushion.castShadow = enableShadows;
      muzzleCushion.receiveShadow = false;
      muzzleCushion.position.set(side * 0.056, -0.014, 0.214);
      muzzleCushion.rotation.set(0.12, side * 0.2, side * -0.14);
      this.headPivot.add(muzzleCushion);
    }

    // Tiny tousled snowy-white crown tuft
    const crownTuft = makeMesh(
      createSculptedFurLockGeometry(0.034, 0.048, 0.036, 0.34, -0.012),
      bodyCoatMat,
      false,
    );
    crownTuft.position.set(0, 0.214, 0.06);
    crownTuft.rotation.x = -0.36;
    this.headPivot.add(crownTuft);

    // Glossy jet-black puppy button nose
    const nose = makeMesh(createPuppyNoseGeometry(), noseMat);
    nose.position.set(0, 0.016, 0.314);
    this.headPivot.add(nose);

    // Soulful deep-set almond chestnut puppy eyes with sculpted dark eyelid rims & furry brow contours
    // matching Udo in Chess Angel's video (no protruding glossy black puppet buttons)
    const eyeRadius = 0.036;
    const sharedEyeGeo = this.trackGeo(createPuppyEyeGeometry(eyeRadius));
    const sharedGlintSoftGeo = this.trackGeo(createFlushEyeGlintGeometry(eyeRadius, 0.105));
    const sharedBrowTuftGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.038, 0.015, 0.02, 0.42, -0.006),
    );
    const sharedUnderEyeTuftGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.03, 0.011, 0.016, 0.46, -0.004),
    );

    for (const side of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(side * 0.085, 0.072, 0.163);
      eyeGroup.rotation.y = side * 0.27;
      eyeGroup.rotation.x = -0.02;
      eyeGroup.rotation.z = side * -0.06;
      this.headPivot.add(eyeGroup);

      const eye = new THREE.Mesh(sharedEyeGeo, eyeIrisMat);
      eye.scale.set(0.98, 0.94, 0.86);
      eyeGroup.add(eye);

      // Sculpted matte dark-espresso almond upper & lower eyelid rims
      const upperLid = makeMesh(createAlmondEyelidGeometry(eyeRadius, true, side), eyelidRimMat, false);
      eyeGroup.add(upperLid);

      const lowerLid = makeMesh(createAlmondEyelidGeometry(eyeRadius, false, side), eyelidRimMat, false);
      eyeGroup.add(lowerLid);

      // Delicate wet cornea catchlight tucked right below the upper eyelid shadow
      const glintSoft = new THREE.Mesh(sharedGlintSoftGeo, eyeCatchlightMat);
      glintSoft.scale.set(0.98, 0.94, 0.86);
      glintSoft.rotation.x = -0.22;
      glintSoft.rotation.y = -0.18;
      eyeGroup.add(glintSoft);

      // Soft arching charcoal-grizzle eyebrow fur contour overhanging the upper lid like in the video
      const browTuft = new THREE.Mesh(sharedBrowTuftGeo, earMat);
      browTuft.position.set(side * 0.004, 0.034, 0.016);
      browTuft.rotation.set(0.16, side * 0.12, side * -0.22);
      eyeGroup.add(browTuft);

      // Subtle under-eye fur contour blending the lower lid smoothly into the charcoal eye patch
      const underEyeTuft = new THREE.Mesh(sharedUnderEyeTuftGeo, earMat);
      underEyeTuft.position.set(side * 0.006, -0.028, 0.012);
      underEyeTuft.rotation.set(-0.1, side * 0.15, side * 0.14);
      eyeGroup.add(underEyeTuft);
    }

    // Articulated fluffy white lower jaw + happy rosy-pink puppy tongue
    this.jawPivot.position.set(0, -0.052, 0.138);
    this.headPivot.add(this.jawPivot);

    const lowerJawBeard = makeMesh(
      createSculptedFurLockGeometry(0.078, 0.048, 0.102, 0.68, 0),
      bodyCoatMat,
    );
    lowerJawBeard.position.set(0, -0.024, 0.088);
    this.jawPivot.add(lowerJawBeard);

    const mouthBed = makeMesh(new THREE.SphereGeometry(0.044, 10, 8), mouthInnerMat, false);
    mouthBed.scale.set(1.0, 0.4, 1.3);
    mouthBed.position.set(0, 0.001, 0.082);
    this.jawPivot.add(mouthBed);

    this.tongueMesh = makeMesh(createSculptedTongueGeometry(), tongueMat, false);
    this.tongueMesh.position.set(0, 0.005, 0.062);
    this.jawPivot.add(this.tongueMesh);

    // 3. Cute High-Set Folded Dark Charcoal V-Ears
    const buildPuppyEar = (side: number, pivot: THREE.Group) => {
      pivot.position.set(side * 0.13, 0.172, 0.018);
      const earFlap = makeMesh(createPuppyButtonEarGeometry(side), earMat);
      pivot.add(earFlap);
      this.headPivot.add(pivot);
    };
    buildPuppyEar(-1, this.earLeftPivot);
    buildPuppyEar(1, this.earRightPivot);

    // 4. Perky Snowy-White Fluffy Terrier Puppy Tail
    this.tailPivot.position.set(0, 0.132, -0.465);
    this.bodyPivot.add(this.tailPivot);

    const tailMesh = makeMesh(createPuppyTailGeometry(), bodyCoatMat);
    this.tailPivot.add(tailMesh);

    // 5. Four Clean Fluffy Snowy-White Puppy Legs & Rounded Paws
    const sharedFrontUpper = this.trackGeo(createSculptedLegSegmentGeometry(0.082, 0.062, 0.285, 0.24));
    const sharedBackUpper = this.trackGeo(createSculptedLegSegmentGeometry(0.098, 0.066, 0.295, 0.26));
    const sharedLowerLeg = this.trackGeo(createSculptedLegSegmentGeometry(0.062, 0.05, 0.27, 0.22));
    const sharedPawMain = this.trackGeo(createSculptedFurLockGeometry(0.068, 0.044, 0.082, 0.8, 0));
    const sharedToeGeo = this.trackGeo(new THREE.SphereGeometry(0.021, 8, 6));
    const sharedSolePad = this.trackGeo(new THREE.SphereGeometry(0.044, 8, 6));

    const buildPuppyLeg = (x: number, y: number, z: number, isBack: boolean): TerrierLegRig => {
      const hip = new THREE.Group();
      hip.position.set(x, y, z);
      this.bodyPivot.add(hip);

      const upper = new THREE.Mesh(isBack ? sharedBackUpper : sharedFrontUpper, bodyCoatMat);
      upper.castShadow = enableShadows;
      upper.receiveShadow = false;
      upper.position.set(0, -0.122, isBack ? -0.01 : 0);
      hip.add(upper);

      const shin = new THREE.Group();
      shin.position.set(0, -0.245, 0);
      hip.add(shin);

      const lower = new THREE.Mesh(sharedLowerLeg, bodyCoatMat);
      lower.castShadow = enableShadows;
      lower.receiveShadow = false;
      lower.position.set(0, -0.115, 0.008);
      shin.add(lower);

      const paw = new THREE.Mesh(sharedPawMain, bodyCoatMat);
      paw.castShadow = enableShadows;
      paw.receiveShadow = false;
      paw.position.set(0, -0.236, 0.03);
      shin.add(paw);

      for (const ang of [-0.38, -0.13, 0.13, 0.38]) {
        const tx = Math.sin(ang) * 0.048;
        const tz = 0.072 + Math.cos(ang) * 0.02;
        const toe = new THREE.Mesh(sharedToeGeo, bodyCoatMat);
        toe.scale.set(0.95, 0.88, 1.25);
        toe.position.set(tx, -0.246, tz);
        toe.rotation.y = ang;
        shin.add(toe);
      }

      const solePad = new THREE.Mesh(sharedSolePad, pawPadMat);
      solePad.scale.set(0.92, 0.26, 1.06);
      solePad.position.set(0, -0.262, 0.032);
      shin.add(solePad);

      return { hip, shin };
    };

    this.legFL = buildPuppyLeg(-0.136, -0.042, 0.34, false);
    this.legFR = buildPuppyLeg(0.136, -0.042, 0.34, false);
    this.legBL = buildPuppyLeg(-0.144, -0.042, -0.355, true);
    this.legBR = buildPuppyLeg(0.144, -0.042, -0.355, true);

    // 6. Energetic paw-kick dust puffs as Udo scampers across the chessboard
    const puffGeo = this.trackGeo(new THREE.SphereGeometry(0.072, 8, 6));
    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf7f5ef,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      this.materials.push(mat);
      const mesh = new THREE.Mesh(puffGeo, mat);
      mesh.visible = false;
      this.dustGroup.add(mesh);
      this.dustPuffs.push({
        mesh,
        mat,
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.38,
        active: false,
      });
    }

    // 7. Magical golden 4-point star glints & fairy-dust motes when Udo leaps from Chess Angel's arms
    const sparkleQuadGeo = this.trackGeo(new THREE.PlaneGeometry(1, 1));
    const sparkleStarMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: tex.sparkleStarMap,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );
    const sparkleMoteMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: tex.sparkleMoteMap,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    );

    this.sparkleStarMesh = new THREE.InstancedMesh(sparkleQuadGeo, sparkleStarMat, SPARKLE_STAR_COUNT);
    this.sparkleStarMesh.frustumCulled = false;
    this.sparkleStarMesh.renderOrder = 6;
    this.dustGroup.add(this.sparkleStarMesh);

    this.sparkleMoteMesh = new THREE.InstancedMesh(sparkleQuadGeo, sparkleMoteMat, SPARKLE_MOTE_COUNT);
    this.sparkleMoteMesh.frustumCulled = false;
    this.sparkleMoteMesh.renderOrder = 6;
    this.dustGroup.add(this.sparkleMoteMesh);

    _sparkleMat4.compose(_sparkleSpawnPos.set(0, 0, 0), _sparkleIdentityQuat, _sparkleZeroScale);
    _sparkleColor.setRGB(0, 0, 0);

    for (let i = 0; i < SPARKLE_STAR_COUNT; i++) {
      this.sparkleStarMesh.setMatrixAt(i, _sparkleMat4);
      this.sparkleStarMesh.setColorAt(i, _sparkleColor);
      this.sparkleStars.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.9,
        baseScale: 0.24,
        roll: 0,
        spinSpeed: 0,
        twinklePhase: 0,
        twinkleFreq: 18,
        swirlFreq: 6,
        colorR: 1,
        colorG: 0.92,
        colorB: 0.5,
        active: false,
      });
    }
    this.sparkleStarMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkleStarMesh.instanceColor) this.sparkleStarMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < SPARKLE_MOTE_COUNT; i++) {
      this.sparkleMoteMesh.setMatrixAt(i, _sparkleMat4);
      this.sparkleMoteMesh.setColorAt(i, _sparkleColor);
      this.sparkleMotes.push({
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.85,
        baseScale: 0.1,
        roll: 0,
        spinSpeed: 0,
        twinklePhase: 0,
        twinkleFreq: 15,
        swirlFreq: 7,
        colorR: 1,
        colorG: 0.9,
        colorB: 0.45,
        active: false,
      });
    }
    this.sparkleMoteMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkleMoteMesh.instanceColor) this.sparkleMoteMesh.instanceColor.needsUpdate = true;

    // Fluffy puppy scale 1.5x larger uniformly in all 3D directions
    this.root.scale.setScalar(1.725);
    this.root.visible = false;
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private emitSparkleParticle(
    pool: LaunchSparkleParticle[],
    isStar: boolean,
    pos: THREE.Vector3,
    forwardDir: THREE.Vector3,
    dogScale: number,
    isInitialBurst: boolean,
  ): void {
    let slot: LaunchSparkleParticle | undefined;
    for (let i = 0; i < pool.length; i++) {
      if (!pool[i].active) {
        slot = pool[i];
        break;
      }
    }
    if (!slot) return;

    const rPick = Math.random();
    const pal =
      rPick < 0.34
        ? SPARKLE_PALETTE[0]
        : rPick < 0.62
          ? SPARKLE_PALETTE[1]
          : rPick < 0.82
            ? SPARKLE_PALETTE[2]
            : rPick < 0.92
              ? SPARKLE_PALETTE[3]
              : SPARKLE_PALETTE[4];

    slot.active = true;
    slot.age = isInitialBurst ? Math.random() * 0.08 : 0;
    slot.life = isStar
      ? (isInitialBurst ? 0.68 : 0.56) + Math.random() * 0.56
      : (isInitialBurst ? 0.62 : 0.5) + Math.random() * 0.52;

    const sizeRoll = Math.random();
    slot.baseScale = isStar
      ? (sizeRoll > 0.86
          ? 0.2 + Math.random() * 0.08
          : sizeRoll > 0.42
            ? 0.085 + Math.random() * 0.07
            : 0.042 + Math.random() * 0.043) * dogScale
      : (0.024 + Math.random() * 0.04) * dogScale;

    slot.roll = isStar ? (Math.random() - 0.5) * 0.32 : Math.random() * Math.PI * 2;
    slot.spinSpeed = isStar ? (Math.random() - 0.5) * 0.55 : (Math.random() - 0.5) * 1.4;
    slot.twinklePhase = Math.random() * Math.PI * 2;
    slot.twinkleFreq = 16 + Math.random() * 18;
    slot.swirlFreq = 5 + Math.random() * 6;
    slot.colorR = pal[0];
    slot.colorG = pal[1];
    slot.colorB = pal[2];

    slot.pos.copy(pos);

    const carrySpeed = (isInitialBurst ? 0.55 + Math.random() * 1.25 : 0.35 + Math.random() * 0.85) * dogScale;
    const radialSpread = (isInitialBurst ? 0.62 : 0.42) * dogScale;
    slot.vel.set(
      forwardDir.x * carrySpeed + (Math.random() - 0.5) * radialSpread,
      (Math.random() - 0.38) * 0.58 * dogScale,
      forwardDir.z * carrySpeed + (Math.random() - 0.5) * radialSpread,
    );
    this.sparklesDirty = true;
  }

  public triggerLaunchSparkles(
    launchOrigin: THREE.Vector3,
    forwardDir: THREE.Vector3,
    dogScale: number,
  ): void {
    _sparkleFwd.set(forwardDir.x, 0, forwardDir.z);
    if (_sparkleFwd.lengthSq() < 1e-5) _sparkleFwd.set(-1, 0, 0);
    _sparkleFwd.normalize();
    this.launchForward.copy(_sparkleFwd);
    _sparkleRight.crossVectors(_sparkleUpAxis, _sparkleFwd).normalize();

    this.sparkleTrailWindowSec = 1.15;
    this.sparkleStarAccum = 0;
    this.sparkleMoteAccum = 0;

    for (let i = 0; i < 54; i++) {
      const backDist = (-0.24 + Math.random() * 1.16) * dogScale;
      const sideOffset = (Math.random() - 0.5) * 1.12 * dogScale;
      const liftOffset = (0.04 + Math.random() * 0.7) * dogScale;
      _sparkleSpawnPos
        .copy(launchOrigin)
        .addScaledVector(_sparkleFwd, -backDist)
        .addScaledVector(_sparkleRight, sideOffset);
      _sparkleSpawnPos.y += liftOffset;
      this.emitSparkleParticle(this.sparkleStars, true, _sparkleSpawnPos, _sparkleFwd, dogScale, true);
    }

    for (let i = 0; i < 82; i++) {
      const backDist = (-0.26 + Math.random() * 1.2) * dogScale;
      const sideOffset = (Math.random() - 0.5) * 1.18 * dogScale;
      const liftOffset = (0.02 + Math.random() * 0.74) * dogScale;
      _sparkleSpawnPos
        .copy(launchOrigin)
        .addScaledVector(_sparkleFwd, -backDist)
        .addScaledVector(_sparkleRight, sideOffset);
      _sparkleSpawnPos.y += liftOffset;
      this.emitSparkleParticle(this.sparkleMotes, false, _sparkleSpawnPos, _sparkleFwd, dogScale, true);
    }
  }

  public resetDust(): void {
    this.dustSpawnAccum = 0;
    for (const p of this.dustPuffs) {
      p.active = false;
      p.mesh.visible = false;
      p.mat.opacity = 0;
    }

    this.sparkleTrailWindowSec = 0;
    this.sparkleStarAccum = 0;
    this.sparkleMoteAccum = 0;
    _sparkleMat4.compose(_sparkleSpawnPos.set(0, 0, 0), _sparkleIdentityQuat, _sparkleZeroScale);
    _sparkleColor.setRGB(0, 0, 0);

    for (let i = 0; i < this.sparkleStars.length; i++) {
      this.sparkleStars[i].active = false;
      this.sparkleStarMesh.setMatrixAt(i, _sparkleMat4);
      this.sparkleStarMesh.setColorAt(i, _sparkleColor);
    }
    this.sparkleStarMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkleStarMesh.instanceColor) this.sparkleStarMesh.instanceColor.needsUpdate = true;

    for (let i = 0; i < this.sparkleMotes.length; i++) {
      this.sparkleMotes[i].active = false;
      this.sparkleMoteMesh.setMatrixAt(i, _sparkleMat4);
      this.sparkleMoteMesh.setColorAt(i, _sparkleColor);
    }
    this.sparkleMoteMesh.instanceMatrix.needsUpdate = true;
    if (this.sparkleMoteMesh.instanceColor) this.sparkleMoteMesh.instanceColor.needsUpdate = true;
    this.sparklesDirty = false;
  }

  /**
   * Animates Udo's joyful, bouncy Jack Russell puppy bounding scamper, floppy V-drop ears,
   * fast happy terrier tail wag, barking jaw & pink puppy tongue, grounded contact shadow,
   * paw dust puffs, and golden launch sparkles.
   */
  public update(
    dt: number,
    elapsedSec: number,
    worldPos: THREE.Vector3,
    groundY: number,
    barkOpen01: number,
    spawnDust: boolean,
    cameraQuat?: THREE.Quaternion,
    moveTangent?: THREE.Vector3,
  ): void {
    const strideFreq = 18.8;
    const phase = elapsedSec * strideFreq;
    const airHeight = Math.max(0, worldPos.y - groundY);
    const leapPoseFactor = THREE.MathUtils.clamp((airHeight - 0.22) * 0.9, 0, 1);

    // Lively puppy bounding bounce & natural gallop pitch
    const gallopBounce = Math.abs(Math.sin(phase * 0.5)) * 0.068 * (1 - 0.55 * leapPoseFactor);
    this.bodyPivot.position.y = 0.56 + gallopBounce;
    this.bodyPivot.rotation.x =
      Math.cos(phase) * 0.095 * (1 - 0.55 * leapPoseFactor) - Math.min(0.06, airHeight * 0.035);
    this.bodyPivot.rotation.z = Math.sin(phase * 0.5) * 0.042;

    // Playful rotary puppy bounding gallop (front pair slightly offset, hind pair driving together with offset)
    const setLeg = (rig: TerrierLegRig, p: number, isBack: boolean) => {
      const runHip = Math.sin(p) * (isBack ? 0.78 : 0.74);
      const swingLift = Math.max(0, -Math.cos(p));
      const runShin = swingLift * (isBack ? -0.56 : 0.74);
      const leapHip = isBack ? 0.42 : -0.54;
      const leapShin = isBack ? -0.44 : 0.88;
      rig.hip.rotation.x = THREE.MathUtils.lerp(runHip, leapHip + runHip * 0.24, leapPoseFactor);
      rig.shin.rotation.x = THREE.MathUtils.lerp(runShin, leapShin + runShin * 0.2, leapPoseFactor);
    };
    setLeg(this.legFL, phase, false);
    setLeg(this.legFR, phase + 0.52, false);
    setLeg(this.legBL, phase + Math.PI, true);
    setLeg(this.legBR, phase + Math.PI + 0.52, true);

    // Expressive puppy head tilt, joyful bounce & barking jaw
    const b = THREE.MathUtils.clamp(barkOpen01, 0, 1);
    const leapSmile = Math.min(0.32, airHeight * 0.16);
    const mouthOpen = Math.max(b, leapSmile);
    this.headPivot.rotation.x = -0.05 - b * 0.14 + Math.sin(phase) * 0.045;
    this.headPivot.rotation.y = Math.sin(elapsedSec * 6.4) * 0.065;
    this.headPivot.rotation.z = Math.sin(elapsedSec * 5.2) * 0.055;
    this.jawPivot.rotation.x = 0.1 + mouthOpen * 0.48;
    this.tongueMesh.position.z = 0.062 + mouthOpen * 0.026;
    this.tongueMesh.rotation.x = 0.12 + mouthOpen * 0.22;

    // Cheerful floppy puppy V-ears bouncing in time with his bounds
    const earBounce = (0.5 - 0.5 * Math.cos(phase - 0.35)) * 0.16 + Math.min(0.2, airHeight * 0.12);
    this.earLeftPivot.rotation.z = -0.04 - earBounce;
    this.earRightPivot.rotation.z = 0.04 + earBounce;
    this.earLeftPivot.rotation.x = -0.03 - earBounce * 0.28 - b * 0.06;
    this.earRightPivot.rotation.x = -0.03 - earBounce * 0.28 - b * 0.06;

    // Fast, happy wagging white terrier puppy tail
    this.tailPivot.rotation.y = Math.sin(elapsedSec * 25.0) * 0.36;
    this.tailPivot.rotation.z = Math.sin(elapsedSec * 25.0) * 0.22;
    this.tailPivot.rotation.x = -0.04 + Math.cos(phase) * 0.06 - leapPoseFactor * 0.06;

    // Grounded contact shadow on the board plane
    const dogScale = Math.max(0.5, this.root.scale.x);
    const invScale = 1 / dogScale;
    this.shadowMesh.position.y = (groundY + 0.016 - worldPos.y) * invScale;
    const boardPresence = THREE.MathUtils.clamp(
      1 - Math.max(Math.abs(worldPos.x) - 4.15, Math.abs(worldPos.z) - 4.15, 0) * 1.8,
      0,
      1,
    );
    const shadowFade = THREE.MathUtils.clamp(1 - airHeight * 0.28, 0.08, 1) * boardPresence;
    this.shadowMesh.scale.setScalar(0.76 + shadowFade * 0.26);
    this.shadowMat.opacity = 0.42 * shadowFade;

    // Magical golden launch sparkles trailing Udo's leap out of Chess Angel's arms
    if (this.sparkleTrailWindowSec > 0 && elapsedSec < this.sparkleTrailWindowSec) {
      const trailIntensity = 1 - elapsedSec / this.sparkleTrailWindowSec;
      if (moveTangent && moveTangent.lengthSq() > 1e-5) {
        _sparkleFwd.set(moveTangent.x, 0, moveTangent.z).normalize();
      } else {
        _sparkleFwd.copy(this.launchForward);
      }
      _sparkleRight.crossVectors(_sparkleUpAxis, _sparkleFwd).normalize();

      const starInterval = THREE.MathUtils.lerp(0.042, 0.011, trailIntensity);
      const moteInterval = THREE.MathUtils.lerp(0.032, 0.0085, trailIntensity);
      this.sparkleStarAccum += dt;
      this.sparkleMoteAccum += dt;

      while (this.sparkleStarAccum >= starInterval) {
        this.sparkleStarAccum -= starInterval;
        const backDist = (-0.06 + Math.random() * 0.62) * dogScale;
        const sideOffset = (Math.random() - 0.5) * 0.62 * dogScale;
        const liftOffset = (0.08 + Math.random() * 0.52) * dogScale;
        _sparkleSpawnPos
          .copy(worldPos)
          .addScaledVector(_sparkleFwd, -backDist)
          .addScaledVector(_sparkleRight, sideOffset);
        _sparkleSpawnPos.y = Math.max(groundY + 0.08, _sparkleSpawnPos.y + liftOffset);
        this.emitSparkleParticle(this.sparkleStars, true, _sparkleSpawnPos, _sparkleFwd, dogScale, false);
      }

      while (this.sparkleMoteAccum >= moteInterval) {
        this.sparkleMoteAccum -= moteInterval;
        const backDist = (-0.08 + Math.random() * 0.68) * dogScale;
        const sideOffset = (Math.random() - 0.5) * 0.68 * dogScale;
        const liftOffset = (0.06 + Math.random() * 0.56) * dogScale;
        _sparkleSpawnPos
          .copy(worldPos)
          .addScaledVector(_sparkleFwd, -backDist)
          .addScaledVector(_sparkleRight, sideOffset);
        _sparkleSpawnPos.y = Math.max(groundY + 0.06, _sparkleSpawnPos.y + liftOffset);
        this.emitSparkleParticle(this.sparkleMotes, false, _sparkleSpawnPos, _sparkleFwd, dogScale, false);
      }
    }

    if (this.sparklesDirty) {
      const billboardBase = cameraQuat ?? _sparkleIdentityQuat;
      let anySparkleActive = false;

      const stepSparklePool = (
        pool: LaunchSparkleParticle[],
        instMesh: THREE.InstancedMesh,
        isStar: boolean,
      ) => {
        for (let i = 0; i < pool.length; i++) {
          const sp = pool[i];
          if (!sp.active) continue;

          sp.age += dt;
          if (sp.age >= sp.life) {
            sp.active = false;
            _sparkleMat4.compose(sp.pos, _sparkleIdentityQuat, _sparkleZeroScale);
            _sparkleColor.setRGB(0, 0, 0);
            instMesh.setMatrixAt(i, _sparkleMat4);
            instMesh.setColorAt(i, _sparkleColor);
            continue;
          }

          anySparkleActive = true;
          const k = sp.age / sp.life;

          sp.pos.addScaledVector(sp.vel, dt);
          sp.pos.y += Math.sin(elapsedSec * sp.swirlFreq + sp.twinklePhase) * 0.16 * dt;
          sp.vel.multiplyScalar(Math.max(0, 1 - dt * 2.7));
          sp.vel.y += 0.18 * dt;
          if (sp.pos.y < groundY + 0.05) {
            sp.pos.y = groundY + 0.05;
            if (sp.vel.y < 0) sp.vel.y *= -0.25;
          }

          const popIn = Math.min(1, k / 0.12);
          const fadeOut = Math.pow(1 - k, 1.65);
          const twinkle = isStar
            ? 0.56 + 0.44 * Math.sin(elapsedSec * sp.twinkleFreq + sp.twinklePhase)
            : 0.72 + 0.28 * Math.sin(elapsedSec * sp.twinkleFreq + sp.twinklePhase);
          const brightness = popIn * fadeOut * twinkle;
          const curScale = sp.baseScale * (0.68 + 0.42 * popIn * (1 - 0.35 * k)) * (0.82 + 0.24 * twinkle);

          _sparkleRollQuat.setFromAxisAngle(_sparkleZAxis, sp.roll + sp.spinSpeed * sp.age);
          _sparkleQuat.copy(billboardBase).multiply(_sparkleRollQuat);
          _sparkleScaleVec.setScalar(curScale);
          _sparkleMat4.compose(sp.pos, _sparkleQuat, _sparkleScaleVec);
          instMesh.setMatrixAt(i, _sparkleMat4);

          _sparkleColor.setRGB(
            sp.colorR * brightness,
            sp.colorG * brightness,
            sp.colorB * brightness,
          );
          instMesh.setColorAt(i, _sparkleColor);
        }

        instMesh.instanceMatrix.needsUpdate = true;
        if (instMesh.instanceColor) instMesh.instanceColor.needsUpdate = true;
      };

      stepSparklePool(this.sparkleStars, this.sparkleStarMesh, true);
      stepSparklePool(this.sparkleMotes, this.sparkleMoteMesh, false);
      this.sparklesDirty = anySparkleActive;
    }

    // Spawn & advance paw puffs when paws touch the chessboard
    const overBoard = Math.abs(worldPos.x) < 4.35 && Math.abs(worldPos.z) < 4.35;
    if (spawnDust && overBoard && airHeight < 0.24 * dogScale) {
      this.dustSpawnAccum += dt;
      if (this.dustSpawnAccum >= 0.044) {
        this.dustSpawnAccum = 0;
        const slot = this.dustPuffs.find((p) => !p.active);
        if (slot) {
          const puffScale = THREE.MathUtils.clamp(dogScale / 1.15, 0.85, 1.65);
          slot.active = true;
          slot.age = 0;
          slot.life = 0.36 + Math.random() * 0.18;
          slot.mesh.visible = true;
          slot.mesh.position.set(
            worldPos.x + (Math.random() - 0.5) * 0.36 * puffScale,
            groundY + 0.08,
            worldPos.z + (Math.random() - 0.5) * 0.36 * puffScale,
          );
          slot.mesh.scale.setScalar((0.55 + Math.random() * 0.42) * puffScale);
          slot.vel.set(
            (Math.random() - 0.5) * 0.8 * puffScale,
            (0.52 + Math.random() * 0.6) * puffScale,
            (Math.random() - 0.5) * 0.8 * puffScale,
          );
          slot.mat.opacity = 0.45;
        }
      }
    }

    for (const p of this.dustPuffs) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        p.mat.opacity = 0;
        continue;
      }
      const k = p.age / p.life;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.vel.multiplyScalar(Math.max(0, 1 - dt * 3.6));
      p.mesh.scale.setScalar(0.55 + k * 1.35);
      p.mat.opacity = 0.45 * (1 - k) * (1 - k);
    }
  }

  public dispose(): void {
    this.sparkleStarMesh.dispose();
    this.sparkleMoteMesh.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
