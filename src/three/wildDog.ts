import * as THREE from 'three';

interface CachedUdoTextures {
  bodyColorMap: THREE.CanvasTexture;
  legColorMap: THREE.CanvasTexture;
  headColorMap: THREE.CanvasTexture;
  earColorMap: THREE.CanvasTexture;
  eyeColorMap: THREE.CanvasTexture;
  wireNormalMap: THREE.CanvasTexture;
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
 * Generates and caches procedural CanvasTextures for Udo faithful to his real photo:
 * - Shaggy wirehaired white terrier coat across his straight back, neck, chest ruff, upper flanks, and upright docked tail
 * - Weathered slate/charcoal-grey dirt-stained downside belly & groin breechings with vertical hanging white-over-grey shaggy hair locks
 * - Speckled muddy-grey dirt streaks on lower forelegs, inner hind thighs/breechings, and paw bottoms
 * - Tousled charcoal-grizzle head/temple/eye mask with a wispy white center forehead parting flowing into his shaggy white muzzle & beard
 */
function getUdoTextures(): CachedUdoTextures {
  if (cachedUdoTextures) return cachedUdoTextures;

  let seed = 4729;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  // 1. Shaggy White Wirehair Body Coat with Realistic Dirty-Grey Downside Belly (512x512)
  // UV mapping in createPuppyBodyGeometry():
  //   u = angle / (2*PI) -> cosA = cos(2*PI*u) (flanks ±1), sinA = sin(2*PI*u) (+1 dorsal spine, -1 ventral belly)
  //   v = (t + 1) * 0.5  -> 0.0 rump (t=-1), 0.5 mid-ribcage (t=0), 1.0 forechest/prosternum (t=+1)
  const bodySize = 512;
  const bodyCanvas = document.createElement('canvas');
  bodyCanvas.width = bodySize;
  bodyCanvas.height = bodySize;
  const bCtx = bodyCanvas.getContext('2d');
  if (bCtx) {
    const bImg = bCtx.createImageData(bodySize, bodySize);
    const bData = bImg.data;

    for (let py = 0; py < bodySize; py++) {
      const v = 1 - py / (bodySize - 1); // 0 = rump .. 1 = forechest
      const t = v * 2 - 1;
      for (let px = 0; px < bodySize; px++) {
        const u = px / (bodySize - 1);
        const angle = u * Math.PI * 2;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle);

        // Jagged vertical shaggy wirehair lock fingers hanging down the flanks into the dirty belly
        const shagFingers =
          0.072 * Math.sin(t * 46.0 + cosA * 6.0) +
          0.048 * Math.sin(t * 108.0 - cosA * 11.0) +
          0.028 * Math.cos(t * 184.0 + sinA * 9.0);

        // Longitudinal distribution of belly dirt matching the photo:
        // Heavy dark grey dirt under the ribcage/brisket & mid-belly (t in [-0.28, +0.52]),
        // plus a secondary grey dirt splash under the rear groin/pelvis (t < -0.42),
        // while keeping the forward upper prosternum ruff & upper back crisp snowy white.
        const ribBellyZone =
          THREE.MathUtils.clamp((t + 0.36) / 0.22, 0, 1) *
          THREE.MathUtils.clamp((0.66 - t) / 0.26, 0, 1);
        const groinSplashZone = THREE.MathUtils.clamp((-t - 0.34) / 0.28, 0, 1) * 0.78;
        const chestTipDust = THREE.MathUtils.clamp((t - 0.56) / 0.24, 0, 1) * 0.32;
        const dirtLongWeight = Math.max(ribBellyZone, groinSplashZone, chestTipDust);

        // Vertical transition from snowy-white upper flank (sinA > 0.08) down into slate/charcoal dirty belly (sinA -> -1)
        const bellyStartSin = 0.04 + shagFingers;
        const rawBellyDepth = THREE.MathUtils.clamp((bellyStartSin - sinA) / 0.62, 0, 1);
        const dirtAmount = Math.pow(rawBellyDepth, 1.12) * dirtLongWeight;

        // Subtle fine wirehair mottling inside the dirty grey fur so it reads as dusty/muddy hair, not flat paint
        const streakMottle =
          0.5 +
          0.32 * Math.sin(t * 142.0 + sinA * 14.0 + cosA * 19.0) +
          0.18 * Math.cos(t * 260.0 - sinA * 22.0);
        const grain = (rand() - 0.5) * 14;

        // Clumped broken-coat wirehair micro-shadowing across the white coat so rough tousled hair locks
        // cast realistic inter-clump crevices (like Udo's rough scruffy coat in the cutout photo)
        const lockClumpA = Math.sin(t * 74.0 + sinA * 22.0 + cosA * 17.0);
        const lockClumpB = Math.cos(t * 138.0 - sinA * 34.0 + cosA * 29.0);
        const lockClumpC = Math.sin(t * 226.0 + angle * 19.0);
        const wireCrevice = Math.pow(
          THREE.MathUtils.clamp(0.5 - 0.26 * lockClumpA - 0.18 * lockClumpB - 0.12 * lockClumpC, 0, 1),
          1.45,
        );
        // Slightly deeper scruffy clump contrast on flanks, shoulders, chest & haunches
        const scruffContrast = (14 + 18 * Math.abs(cosA)) * wireCrevice;

        // Clean rough-white top coat (#dce0e6 crevices .. #ffffff wiry tips) blending into slate-charcoal dirty belly
        const cleanR = 254 + sinA * 1.5 - scruffContrast * 1.02;
        const cleanG = 253 + sinA * 1.5 - scruffContrast * 1.0;
        const cleanB = 249 + sinA * 2.5 - scruffContrast * 0.92;

        const deepSoot = THREE.MathUtils.clamp((-sinA - 0.32) / 0.58, 0, 1);
        const dirtR = THREE.MathUtils.lerp(116, 42, deepSoot) + (streakMottle - 0.5) * 38;
        const dirtG = THREE.MathUtils.lerp(118, 44, deepSoot) + (streakMottle - 0.5) * 38;
        const dirtB = THREE.MathUtils.lerp(122, 48, deepSoot) + (streakMottle - 0.5) * 39;

        const r = THREE.MathUtils.lerp(cleanR, dirtR, dirtAmount) + grain * (0.34 + dirtAmount * 0.52);
        const g = THREE.MathUtils.lerp(cleanG, dirtG, dirtAmount) + grain * (0.34 + dirtAmount * 0.52);
        const b = THREE.MathUtils.lerp(cleanB, dirtB, dirtAmount) + grain * (0.34 + dirtAmount * 0.52);

        const idx = (py * bodySize + px) * 4;
        bData[idx] = Math.round(THREE.MathUtils.clamp(r, 0, 255));
        bData[idx + 1] = Math.round(THREE.MathUtils.clamp(g, 0, 255));
        bData[idx + 2] = Math.round(THREE.MathUtils.clamp(b, 0, 255));
        bData[idx + 3] = 255;
      }
    }
    bCtx.putImageData(bImg, 0, 0);

    // Paint 10,800 tousled, crisscrossing V-clumped wirehair locks (paired shadow crevice + stiff bright guard hair)
    bCtx.lineCap = 'round';
    for (let i = 0; i < 10800; i++) {
      const u = rand();
      const v = rand();
      const angle = u * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const t = v * 2 - 1;

      const px = u * bodySize;
      const py = (1 - v) * bodySize;

      // Unruly broken-coat splay: mostly sweeping downward/backward, with wiry cowlicks splaying at ±35 deg
      const downDu = cosA >= 0 ? -1 : 1;
      const cowlickSplay = (rand() - 0.5) * 1.15;
      const strandPx = 9 + rand() * 25;
      const dx = downDu * strandPx * (0.48 + 0.52 * Math.abs(cosA)) + cowlickSplay * 7.5;
      const dy = (0.25 + (rand() - 0.5) * 1.35) * 11.5;

      const inDirtyBelly =
        sinA < 0.02 && ((t > -0.34 && t < 0.62) || t < -0.44);
      const onTransition =
        sinA >= -0.28 && sinA <= 0.16 && t > -0.38 && t < 0.64;

      const width = 0.75 + rand() * 1.45;
      const kinkX = px + dx * 0.48 + (rand() - 0.5) * 4.2;
      const kinkY = py + dy * 0.46 + (rand() - 0.5) * 4.2;

      if (onTransition && rand() < 0.66) {
        // Jagged white scruffy locks overhanging the dark dirty-grey belly edge
        bCtx.strokeStyle = `rgba(118, 122, 128, ${(0.22 + rand() * 0.24).toFixed(3)})`;
        bCtx.lineWidth = width + 0.45;
        bCtx.beginPath();
        bCtx.moveTo(px + 0.8, py + 0.9);
        bCtx.quadraticCurveTo(kinkX + 0.8, kinkY + 0.9, px + dx + 0.8, py + dy + 0.9);
        bCtx.stroke();

        bCtx.strokeStyle = `rgba(254, 253, 250, ${(0.42 + rand() * 0.42).toFixed(3)})`;
        bCtx.lineWidth = width;
      } else if (inDirtyBelly) {
        const darkRoll = rand();
        if (darkRoll < 0.48) {
          bCtx.strokeStyle = `rgba(36, 38, 42, ${(0.28 + rand() * 0.34).toFixed(3)})`;
        } else if (darkRoll < 0.8) {
          bCtx.strokeStyle = `rgba(96, 100, 106, ${(0.26 + rand() * 0.28).toFixed(3)})`;
        } else {
          bCtx.strokeStyle = `rgba(226, 228, 232, ${(0.24 + rand() * 0.28).toFixed(3)})`;
        }
        bCtx.lineWidth = width;
      } else {
        // Alternating scruffy inter-lock shadow crevices & crisp bright stiff outer wirehairs on white coat
        const roll = rand();
        if (roll < 0.36) {
          bCtx.strokeStyle = `rgba(156, 160, 168, ${(0.18 + rand() * 0.24).toFixed(3)})`;
        } else if (roll < 0.54) {
          bCtx.strokeStyle = `rgba(192, 195, 202, ${(0.2 + rand() * 0.24).toFixed(3)})`;
        } else {
          bCtx.strokeStyle = `rgba(255, 255, 255, ${(0.34 + rand() * 0.42).toFixed(3)})`;
        }
        bCtx.lineWidth = width;
      }

      bCtx.beginPath();
      bCtx.moveTo(px, py);
      bCtx.quadraticCurveTo(kinkX, kinkY, px + dx, py + dy);
      bCtx.stroke();
    }
  }

  // 1b. Shaggy Terrier Leg & Breeching Texture (256x256):
  // Snowy-white upper outer shoulder/thigh with dark grey dirty inner/rear thigh breeching
  // and speckled muddy-grey lower legs & paw rims matching the photo.
  const legSize = 256;
  const legCanvas = document.createElement('canvas');
  legCanvas.width = legSize;
  legCanvas.height = legSize;
  const lCtx = legCanvas.getContext('2d');
  if (lCtx) {
    const lImg = lCtx.createImageData(legSize, legSize);
    const lData = lImg.data;

    for (let py = 0; py < legSize; py++) {
      const v = 1 - py / (legSize - 1); // 1.0 = top hip/shoulder .. 0.0 = paw sole
      for (let px = 0; px < legSize; px++) {
        const u = px / (legSize - 1);
        const angle = u * Math.PI * 2;
        const cosA = Math.cos(angle);
        const sinA = Math.sin(angle); // +1 front of leg, -1 rear hamstring/breeching

        // Dark grey dirty shadow on rear/inner upper breeching (seen behind stifle in photo)
        const rearBreechDirt =
          THREE.MathUtils.clamp((-sinA - 0.12) / 0.72, 0, 1) *
          THREE.MathUtils.clamp((v - 0.42) / 0.25, 0, 1) *
          THREE.MathUtils.clamp((0.95 - v) / 0.18, 0, 1) *
          0.74;

        // Muddy-grey road-splash speckles & streaks on lower forearms, shins, and paw bottoms
        const speckleWave =
          0.5 +
          0.3 * Math.sin(u * 44.0 + v * 58.0) +
          0.2 * Math.cos(u * 92.0 - v * 84.0);
        const lowerSplash =
          THREE.MathUtils.clamp((0.62 - v) / 0.52, 0, 1) * (0.18 + 0.36 * speckleWave) +
          THREE.MathUtils.clamp((0.16 - v) / 0.16, 0, 1) * 0.48;

        const legCrevice = Math.pow(
          THREE.MathUtils.clamp(0.5 - 0.3 * Math.sin(u * 52.0 + v * 36.0) - 0.22 * Math.cos(u * 104.0 - v * 64.0), 0, 1),
          1.35,
        );
        const dirt = THREE.MathUtils.clamp(Math.max(rearBreechDirt, lowerSplash), 0, 0.86);
        const grain = (rand() - 0.5) * 18;
        const cleanLegVal = 253 - legCrevice * 24;
        const baseVal = THREE.MathUtils.lerp(cleanLegVal, 52, dirt) + grain * (0.3 + dirt * 0.5);

        const idx = (py * legSize + px) * 4;
        lData[idx] = Math.round(THREE.MathUtils.clamp(baseVal, 0, 255));
        lData[idx + 1] = Math.round(THREE.MathUtils.clamp(baseVal - dirt * 2, 0, 255));
        lData[idx + 2] = Math.round(THREE.MathUtils.clamp(baseVal - 2 + dirt * 3, 0, 255));
        lData[idx + 3] = 255;
      }
    }
    lCtx.putImageData(lImg, 0, 0);

    // Tousled scruffy wirehair locks & muddy speckle strokes down the legs
    lCtx.lineCap = 'round';
    for (let i = 0; i < 3800; i++) {
      const x = rand() * legSize;
      const y = rand() * legSize;
      const v = 1 - y / legSize;
      const len = 7 + rand() * 17;
      const splay = (rand() - 0.5) * 9.5;
      const isMuddy = v < 0.64 && rand() < (0.26 + (0.64 - v) * 0.68);
      if (isMuddy) {
        lCtx.strokeStyle = `rgba(${52 + Math.round(rand() * 58)}, ${54 + Math.round(rand() * 58)}, ${58 + Math.round(rand() * 60)}, ${(0.25 + rand() * 0.3).toFixed(3)})`;
      } else if (rand() < 0.38) {
        lCtx.strokeStyle = `rgba(154, 158, 166, ${(0.2 + rand() * 0.25).toFixed(3)})`;
      } else {
        lCtx.strokeStyle = `rgba(255, 254, 252, ${(0.34 + rand() * 0.38).toFixed(3)})`;
      }
      lCtx.lineWidth = 0.75 + rand() * 1.35;
      lCtx.beginPath();
      lCtx.moveTo(x, y);
      lCtx.quadraticCurveTo(x + splay * 0.55, y + len * 0.48, x + splay, y + len);
      lCtx.stroke();
    }
  }

  // 2. Tousled Shaggy Terrier Head Coat Texture (512x512):
  // Charcoal-grizzle skull, eye & temple mask with wispy white center forehead parting,
  // shaggy snowy-white muzzle, and subtle grey dirt/shadow under the chin beard.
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
          0.026 * Math.sin(latAbs * 28.0 + v * 21.0) +
          0.018 * Math.cos(sinA * 24.0 - v * 29.0);

        // Tousled charcoal-grizzle eye, brow, crown & upper-cheek patches matching the photo
        if (sinA > -0.22 && v > 0.21 && v < 0.63) {
          const eyeForwardPeak = 0.088 * Math.exp(-Math.pow((sinA - 0.24) / 0.32, 2));
          const cheekReach = 0.495 + eyeForwardPeak + furFeather;
          const frontFade = THREE.MathUtils.clamp((cheekReach - v) / 0.065, 0, 1);
          const napeFade = THREE.MathUtils.clamp((v - (0.245 + furFeather * 0.5)) / 0.06, 0, 1);
          const lowerCheekFade = THREE.MathUtils.clamp((sinA + 0.16 + furFeather * 0.4) / 0.16, 0, 1);

          // Narrower wispy white center forehead parting/blaze on crown, flaring wide into the white muzzle
          let blazeWhiteness = 0;
          if (sinA > 0.08) {
            const bridgePinch = -0.045 * Math.exp(-Math.pow((v - 0.45) / 0.08, 2));
            const crownWisp = 0.035 * Math.exp(-Math.pow((v - 0.3) / 0.1, 2));
            const muzzleOpen = v > 0.47 ? Math.pow((v - 0.47) / 0.13, 1.25) * 0.5 : 0;
            const blazeHalfWidth = Math.max(0.065, 0.125 + bridgePinch + crownWisp + muzzleOpen + furFeather * 0.4);
            blazeWhiteness =
              1 - THREE.MathUtils.clamp((latAbs - blazeHalfWidth * 0.55) / (blazeHalfWidth * 0.68), 0, 1);
          }

          darkMask = frontFade * napeFade * lowerCheekFade * (1 - blazeWhiteness * 0.92);
        }

        // Subtle weathered grey beard/chin underside shadow (like in the photo under Udo's chin)
        const chinBeardDirt =
          sinA < -0.52 && v > 0.34 && v < 0.86
            ? THREE.MathUtils.clamp((-sinA - 0.52) / 0.44, 0, 1) * 0.42
            : 0;

        const grizzleWave = 0.5 + 0.5 * Math.sin(latAbs * 38.0 - v * 31.0 + sinA * 17.0);
        const darkR = 32 + grizzleWave * 34;
        const darkG = 34 + grizzleWave * 35;
        const darkB = 37 + grizzleWave * 37;

        const muzzleScruffCrevice = Math.pow(
          THREE.MathUtils.clamp(0.5 - 0.28 * Math.sin(angle * 22.0 + v * 48.0) - 0.22 * Math.cos(angle * 39.0 - v * 72.0), 0, 1),
          1.4,
        );
        const cleanHeadBase = 254 - muzzleScruffCrevice * 22;
        const effectiveDark = Math.max(darkMask, chinBeardDirt);
        const grain = (rand() - 0.5) * 15;
        const r = cleanHeadBase * (1 - effectiveDark) + darkR * effectiveDark + grain * (0.28 + effectiveDark * 0.55);
        const g = (cleanHeadBase - 1) * (1 - effectiveDark) + darkG * effectiveDark + grain * (0.28 + effectiveDark * 0.55);
        const b = (cleanHeadBase - 4) * (1 - effectiveDark) + darkB * effectiveDark + grain * (0.28 + effectiveDark * 0.55);

        const idx = (py * headSize + px) * 4;
        data[idx] = Math.round(THREE.MathUtils.clamp(r, 0, 255));
        data[idx + 1] = Math.round(THREE.MathUtils.clamp(g, 0, 255));
        data[idx + 2] = Math.round(THREE.MathUtils.clamp(b, 0, 255));
        data[idx + 3] = 255;
      }
    }
    hCtx.putImageData(img, 0, 0);

    // Tousled shaggy wirehair strokes radiating across brows, cheeks, center parting & scruffy white muzzle beard
    hCtx.lineCap = 'round';
    for (let i = 0; i < 9600; i++) {
      const u = rand();
      const v = rand();
      const px = u * headSize;
      const py = (1 - v) * headSize;
      const angle = u * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const latAbs = Math.abs(cosA);

      const inMaskZone = sinA > -0.14 && v > 0.27 && v < 0.56 && latAbs > 0.15;
      const onBlazeBorder = sinA > 0.14 && v > 0.26 && v < 0.55 && latAbs > 0.06 && latAbs < 0.28;
      const len = 8 + rand() * 18;
      const dirX = Math.sign(cosA || 1) * (3.2 + rand() * 7.4) + (rand() - 0.5) * 4.2;
      const dirY = (v > 0.5 ? 0.56 : 0.86) * len + (rand() - 0.5) * 4.0;

      if (onBlazeBorder && rand() < 0.66) {
        hCtx.strokeStyle = `rgba(254, 254, 255, ${(0.36 + rand() * 0.38).toFixed(3)})`;
        hCtx.lineWidth = 0.85 + rand() * 1.25;
      } else if (inMaskZone) {
        const roll = rand();
        if (roll > 0.68) {
          hCtx.strokeStyle = `rgba(228, 231, 236, ${(0.26 + rand() * 0.3).toFixed(3)})`;
        } else if (roll > 0.36) {
          hCtx.strokeStyle = `rgba(96, 100, 108, ${(0.25 + rand() * 0.28).toFixed(3)})`;
        } else {
          hCtx.strokeStyle = `rgba(18, 20, 24, ${(0.32 + rand() * 0.32).toFixed(3)})`;
        }
        hCtx.lineWidth = 0.8 + rand() * 1.2;
      } else {
        // Scruffy wiry beard & muzzle clump crevices + bright stiff guard hairs
        if (rand() < 0.36) {
          hCtx.strokeStyle = `rgba(150, 154, 162, ${(0.2 + rand() * 0.24).toFixed(3)})`;
        } else {
          hCtx.strokeStyle = `rgba(255, 255, 253, ${(0.34 + rand() * 0.4).toFixed(3)})`;
        }
        hCtx.lineWidth = 0.8 + rand() * 1.35;
      }
      hCtx.beginPath();
      hCtx.moveTo(px, py);
      hCtx.quadraticCurveTo(px + dirX * 0.48 + (rand() - 0.5) * 2.6, py + dirY * 0.45, px + dirX, py + dirY);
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

  // 5. Coarse Scruffy Broken-Coat Wirehair Heightfield (512x512, seamless wrap, linear data)
  const bumpSize = 512;
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = bumpSize;
  bumpCanvas.height = bumpSize;
  const bumpCtx = bumpCanvas.getContext('2d');

  const normalCanvas = document.createElement('canvas');
  normalCanvas.width = bumpSize;
  normalCanvas.height = bumpSize;
  const nCtx = normalCanvas.getContext('2d');
  if (nCtx) {
    nCtx.fillStyle = '#8080ff';
    nCtx.fillRect(0, 0, bumpSize, bumpSize);
  }

  // 6. Height-Correlated Scruffy Wirehair Roughness Map (512x512, linear data)
  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = bumpSize;
  roughCanvas.height = bumpSize;
  const rCtx = roughCanvas.getContext('2d');
  if (rCtx) {
    rCtx.fillStyle = '#dedede';
    rCtx.fillRect(0, 0, bumpSize, bumpSize);
  }

  if (bumpCtx) {
    bumpCtx.fillStyle = '#747474';
    bumpCtx.fillRect(0, 0, bumpSize, bumpSize);
    bumpCtx.lineCap = 'round';

    const strokeWrapped = (
      ctx: CanvasRenderingContext2D,
      x0: number,
      y0: number,
      cx1: number,
      cy1: number,
      x2: number,
      y2: number,
    ) => {
      const margin = 34;
      const oxList =
        x0 < margin || x2 < margin
          ? [0, bumpSize]
          : x0 > bumpSize - margin || x2 > bumpSize - margin
            ? [0, -bumpSize]
            : [0];
      const oyList =
        y0 < margin || y2 < margin
          ? [0, bumpSize]
          : y0 > bumpSize - margin || y2 > bumpSize - margin
            ? [0, -bumpSize]
            : [0];
      for (let ix = 0; ix < oxList.length; ix++) {
        const ox = oxList[ix];
        for (let iy = 0; iy < oyList.length; iy++) {
          const oy = oyList[iy];
          ctx.beginPath();
          ctx.moveTo(x0 + ox, y0 + oy);
          ctx.quadraticCurveTo(cx1 + ox, cy1 + oy, x2 + ox, y2 + oy);
          ctx.stroke();
        }
      }
    };

    // Pass A: Deep jagged parting crevices between tousled wirehair clumps
    for (let i = 0; i < 2400; i++) {
      const x = rand() * bumpSize;
      const y = rand() * bumpSize;
      const len = 12 + rand() * 22;
      const splay = (rand() - 0.5) * 14.0;
      const shade = Math.round(16 + rand() * 34);
      bumpCtx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, 0.68)`;
      bumpCtx.lineWidth = 1.6 + rand() * 2.4;
      strokeWrapped(
        bumpCtx,
        x,
        y,
        x + splay * 0.45 + (rand() - 0.5) * 4.5,
        y + len * 0.52,
        x + splay,
        y + len,
      );
    }

    // Pass B: Converging V-shaped scruffy terrier hair locks at irregular broken-coat angles
    for (let c = 0; c < 1850; c++) {
      const rootX = rand() * bumpSize;
      const rootY = rand() * bumpSize;
      const clumpLen = 13 + rand() * 20;
      const clumpTilt = (rand() - 0.5) * 15.0;
      const tipX = rootX + clumpTilt;
      const tipY = rootY + clumpLen;
      const strands = 3 + Math.floor(rand() * 3);
      for (let s = 0; s < strands; s++) {
        const spread = (s - (strands - 1) * 0.5) * (2.1 + rand() * 1.4);
        const sx = rootX + spread;
        const sy = rootY + (rand() - 0.5) * 2.5;
        const shade = Math.round(134 + rand() * 86);
        bumpCtx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, 0.62)`;
        bumpCtx.lineWidth = 1.15 + rand() * 1.45;
        strokeWrapped(
          bumpCtx,
          sx,
          sy,
          (sx + tipX) * 0.5 + (rand() - 0.5) * 3.8,
          (sy + tipY) * 0.5,
          tipX + (rand() - 0.5) * 1.6,
          tipY + (rand() - 0.5) * 2.0,
        );
      }
    }

    // Pass C: Crisp raised wiry guard-hair bristles & stray cowlick fibers
    for (let i = 0; i < 4600; i++) {
      const x = rand() * bumpSize;
      const y = rand() * bumpSize;
      const len = 8 + rand() * 18;
      const kink = (rand() - 0.5) * 11.5;
      const shade = Math.round(208 + rand() * 47);
      bumpCtx.strokeStyle = `rgba(${shade}, ${shade}, ${shade}, 0.72)`;
      bumpCtx.lineWidth = 0.8 + rand() * 1.25;
      strokeWrapped(
        bumpCtx,
        x,
        y,
        x + kink * 0.62 + (rand() - 0.5) * 3.6,
        y + len * 0.48,
        x + kink,
        y + len,
      );
    }

    // Derive analytical 3x3 Sobel tangent-space normal map + height-correlated roughness map
    const hImg = bumpCtx.getImageData(0, 0, bumpSize, bumpSize);
    const hData = hImg.data;
    const mask = bumpSize - 1;
    const strength = 3.85;

    if (nCtx) {
      const nImg = nCtx.createImageData(bumpSize, bumpSize);
      const nData = nImg.data;
      const rImg = rCtx ? rCtx.createImageData(bumpSize, bumpSize) : null;
      const rData = rImg ? rImg.data : null;

      const sampleH = (px: number, py: number): number =>
        hData[((py & mask) * bumpSize + (px & mask)) * 4] * (1 / 255);

      for (let y = 0; y < bumpSize; y++) {
        for (let x = 0; x < bumpSize; x++) {
          const tl = sampleH(x - 1, y - 1);
          const tc = sampleH(x, y - 1);
          const tr = sampleH(x + 1, y - 1);
          const ml = sampleH(x - 1, y);
          const mc = sampleH(x, y);
          const mr = sampleH(x + 1, y);
          const bl = sampleH(x - 1, y + 1);
          const bc = sampleH(x, y + 1);
          const br = sampleH(x + 1, y + 1);

          const gx = tr + 2 * mr + br - (tl + 2 * ml + bl);
          const gy = bl + 2 * bc + br - (tl + 2 * tc + tr);

          const nx = -gx * strength;
          const ny = gy * strength;
          const nz = 1.0;
          const invLen = 1.0 / Math.hypot(nx, ny, nz);

          const idx = (y * bumpSize + x) * 4;
          nData[idx] = Math.max(0, Math.min(255, Math.round((nx * invLen * 0.5 + 0.5) * 255)));
          nData[idx + 1] = Math.max(0, Math.min(255, Math.round((ny * invLen * 0.5 + 0.5) * 255)));
          nData[idx + 2] = Math.max(0, Math.min(255, Math.round((nz * invLen * 0.5 + 0.5) * 255)));
          nData[idx + 3] = 255;

          if (rData) {
            // Deep crevices are ultra-matte (250), raised coarse wire bristles catch dry highlight (184..208)
            const roughByte = Math.max(
              178,
              Math.min(252, Math.round(250 - mc * 66 + (rand() - 0.5) * 10)),
            );
            rData[idx] = roughByte;
            rData[idx + 1] = roughByte;
            rData[idx + 2] = roughByte;
            rData[idx + 3] = 255;
          }
        }
      }
      nCtx.putImageData(nImg, 0, 0);
      if (rCtx && rImg) {
        rCtx.putImageData(rImg, 0, 0);
      }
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

  const legColorMap = new THREE.CanvasTexture(legCanvas);
  legColorMap.colorSpace = THREE.SRGBColorSpace;
  legColorMap.wrapS = THREE.RepeatWrapping;
  legColorMap.wrapT = THREE.ClampToEdgeWrapping;
  legColorMap.anisotropy = 4;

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

  const wireNormalMap = new THREE.CanvasTexture(normalCanvas);
  wireNormalMap.wrapS = THREE.RepeatWrapping;
  wireNormalMap.wrapT = THREE.RepeatWrapping;
  wireNormalMap.repeat.set(2.2, 2.2);
  wireNormalMap.anisotropy = 4;

  const wireBumpMap = new THREE.CanvasTexture(bumpCanvas);
  wireBumpMap.wrapS = THREE.RepeatWrapping;
  wireBumpMap.wrapT = THREE.RepeatWrapping;
  wireBumpMap.repeat.set(2.2, 2.2);

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(2.2, 2.2);

  const shadowMap = new THREE.CanvasTexture(shadowCanvas);
  shadowMap.colorSpace = THREE.SRGBColorSpace;

  const sparkleStarMap = new THREE.CanvasTexture(starCanvas);
  sparkleStarMap.colorSpace = THREE.SRGBColorSpace;

  const sparkleMoteMap = new THREE.CanvasTexture(moteCanvas);
  sparkleMoteMap.colorSpace = THREE.SRGBColorSpace;

  cachedUdoTextures = {
    bodyColorMap,
    legColorMap,
    headColorMap,
    earColorMap,
    eyeColorMap,
    wireNormalMap,
    wireBumpMap,
    roughnessMap,
    shadowMap,
    sparkleStarMap,
    sparkleMoteMap,
  };
  return cachedUdoTextures;
}

/**
 * Sculpts Udo's authentic wirehaired Parson/Jack Russell Terrier torso matching the photo:
 * - Rectangular terrier body with a straight, level wiry back from withers to croup
 * - Prominent forward-projecting shaggy prosternum (forechest) ahead of the forelegs
 * - Deep shaggy brisket/ribcage underline followed by an athletic terrier abdominal tuck-up
 * - Sculpted shaggy wirehair fur lock waves along the hanging belly skirt, chest, and scruff
 */
function createPuppyBodyGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 56, 42);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  const halfLen = 0.472;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i); // -1 (rump) .. +1 (prosternum / front chest)
    const sz = pos.getZ(i);

    const t = sy;
    const vNorm = (t + 1) * 0.5;
    const radial = Math.sqrt(sx * sx + sz * sz);
    // Keep torso cross-section fuller near croup & prosternum ends like a real rectangular terrier trunk
    const trunkRadial = Math.pow(Math.max(0, 1 - t * t), 0.37);
    const angle = Math.atan2(-sz, sx);
    const cosA = radial > 1e-5 ? sx / radial : 0;
    const sinA = radial > 1e-5 ? -sz / radial : 0;
    const absCos = Math.abs(cosA);

    // Trim, oval terrier ribcage width (deeper than wide, neat loin waist, muscular croup)
    const ribWidth =
      0.184 *
      (1.0 +
        0.105 * Math.exp(-Math.pow((t - 0.24) / 0.42, 2)) -
        0.095 * Math.exp(-Math.pow((t + 0.26) / 0.3, 2)) +
        0.045 * Math.exp(-Math.pow((t + 0.62) / 0.28, 2)));

    // Straight, level terrier topline from withers (t ≈ +0.46) back to croup (t ≈ -0.66)
    const levelBackSupport =
      0.036 * Math.exp(-Math.pow((t + 0.62) / 0.26, 2)) +
      0.034 * Math.exp(-Math.pow((t - 0.56) / 0.28, 2));
    const topHeight = 0.178 + levelBackSupport;

    // Deep shaggy brisket behind the elbows (t ≈ +0.18), rising into a clear terrier loin tuck-up (t ≈ -0.38)
    const brisketDrop = 0.044 * Math.exp(-Math.pow((t - 0.18) / 0.42, 2));
    const loinTuckUp = -0.058 * Math.exp(-Math.pow((t + 0.38) / 0.27, 2));
    const bellyDepth = Math.max(0.122, 0.174 + brisketDrop + loinTuckUp);

    // Shaggy wirehair fur relief concentrated where the photo shows zig-zag longer shaggy hair:
    // hanging lower belly skirt, front chest/prosternum, flanks, and subtle wiry dorsal scruff
    const bellySkirtWeight =
      THREE.MathUtils.clamp((-sinA - 0.22) / 0.65, 0, 1) *
      THREE.MathUtils.clamp((t + 0.34) / 0.22, 0, 1) *
      THREE.MathUtils.clamp((0.72 - t) / 0.28, 0, 1);
    const chestShagWeight =
      THREE.MathUtils.clamp((t - 0.46) / 0.42, 0, 1) *
      THREE.MathUtils.clamp((0.45 - sinA) / 0.85, 0, 1);
    const dorsalScruffWeight = Math.max(0, sinA - 0.62) * 0.65;

    const shagWave =
      0.55 * Math.sin(t * 34.0 + absCos * 9.0) +
      0.45 * Math.cos(t * 62.0 - sinA * 11.0);

    const flankShag =
      1.0 +
      (0.016 + 0.022 * chestShagWeight + 0.014 * dorsalScruffWeight) *
        shagWave *
        (1 - Math.pow(Math.abs(t), 3.2));

    const x = cosA * trunkRadial * ribWidth * flankShag;

    let y = (sinA >= 0 ? sinA * topHeight : sinA * bellyDepth) * trunkRadial * flankShag;
    // Keep dorsal topline crisp and straight across mid-back & loin, with slight withers rise
    const spineArchLift =
      0.014 * Math.exp(-Math.pow((t - 0.52) / 0.34, 2)) -
      0.016 * Math.pow(Math.max(0, -t - 0.68) / 0.32, 1.7);
    y += spineArchLift;

    // Hanging shaggy belly hair tufts extending downward along the ribcage underline
    if (bellySkirtWeight > 0) {
      const hangingLock = 0.5 + 0.5 * Math.sin(t * 44.0 + cosA * 8.0);
      y -= bellySkirtWeight * (0.01 + 0.018 * hangingLock) * trunkRadial;
    }

    // Forward-jutting prosternum bulge on the lower front chest (ahead of the forelegs, like the photo)
    const prosternumPush =
      t > 0.35 && sinA < 0.38
        ? 0.036 *
          Math.pow((t - 0.35) / 0.65, 1.3) *
          Math.exp(-Math.pow((sinA + 0.14) / 0.48, 2))
        : 0;
    const z = (t >= 0 ? t * halfLen * 1.01 : t * halfLen * 0.99) + prosternumPush;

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
 * Sculpts Udo's tousled rough-coated Jack Russell Terrier head & shaggy white wirehaired muzzle
 * matching the photo (slim terrier skull width, scruffy cheek/chin beard contour, distinct brow stop).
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

    // Shaggy wirehaired terrier muzzle furnishings & chin beard (trim lateral skull, scruffy beard below)
    const muzzleFluff =
      0.023 *
      Math.exp(-Math.pow((t - 0.46) / 0.36, 2)) *
      Math.exp(-Math.pow((sinA + 0.16) / 0.56, 2)) *
      (0.54 + 0.46 * absCos);

    const cheekFluff =
      0.011 *
      Math.exp(-Math.pow((t + 0.05) / 0.34, 2)) *
      Math.exp(-Math.pow((sinA + 0.14) / 0.5, 2)) *
      absCos;

    const scruffyWave =
      0.0045 *
      Math.sin(t * 28.0 + angle * 7.0) *
      (1 - t * t) *
      (0.55 + 0.45 * Math.max(0, -sinA));

    const eyeSocket =
      -0.019 *
      Math.exp(-Math.pow((t - 0.04) / 0.14, 2)) *
      Math.exp(-Math.pow((sinA - 0.3) / 0.19, 2)) *
      Math.exp(-Math.pow((absCos - 0.52) / 0.22, 2));

    const browRidge =
      0.023 *
      Math.exp(-Math.pow((t - 0.02) / 0.19, 2)) *
      Math.exp(-Math.pow((sinA - 0.6) / 0.2, 2)) *
      Math.exp(-Math.pow((absCos - 0.46) / 0.3, 2));

    const muzzleEndRound = t > 0.68 ? 1.0 - 0.19 * Math.pow((t - 0.68) / 0.32, 1.8) : 1.0;
    const widthProfile =
      (0.122 + 0.067 * stopStep) * muzzleEndRound + muzzleFluff + cheekFluff + eyeSocket + scruffyWave;
    const topProfile =
      (0.118 + 0.092 * stopStep) * muzzleEndRound + browRidge + eyeSocket * 0.35 + scruffyWave * 0.6;
    const botProfile =
      (0.116 + 0.038 * stopStep) * muzzleEndRound + muzzleFluff * 0.52 + Math.abs(scruffyWave) * 1.1;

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
    new THREE.Vector3(side * 0.038, 0.046, 0.016),
    new THREE.Vector3(side * 0.080, 0.030, 0.054),
    new THREE.Vector3(side * 0.105, -0.044, 0.088),
    new THREE.Vector3(side * 0.098, -0.124, 0.106),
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
  uvZone: 'clean' | 'dirty-belly' = 'clean',
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 14, 12);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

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

    if (uvZone === 'dirty-belly') {
      // Sample directly from the dark slate-grey dirty belly band (u ≈ 0.75 -> sinA = -1, v ≈ 0.55)
      uv.setXY(i, 0.72 + sx * 0.05, 0.45 + sz * 0.12);
    } else {
      // Sample directly from the clean snowy-white dorsal/chest fur region (u ≈ 0.25 -> sinA = +1)
      uv.setXY(i, 0.22 + sx * 0.06, 0.65 + sz * 0.1);
    }
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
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
 * Sculpts Udo's upright docked rough-coated Jack Russell Terrier "carrot" tail matching the photo:
 * thick shaggy base at the croup, standing nearly straight up and tapering to a fluffy pointed tip.
 */
function createPuppyTailGeometry(): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 20, 16);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);

    const u = (sy + 1) * 0.5; // 0 = croup base .. 1 = upright docked tip
    const shagRipple = 1 + 0.09 * Math.sin(u * 22.0 + Math.atan2(sz, sx) * 4.0) * Math.sin(u * Math.PI);
    const radius =
      0.064 * (1 - 0.72 * Math.pow(u, 1.28)) * (1 + 0.14 * Math.sin(u * Math.PI)) * shagRipple;
    const rearFeather = sz < 0 ? 1 + 0.26 * Math.sin(u * Math.PI) * (-sz) : 1;
    const x = sx * radius;
    const y = u * 0.248;
    const z = sz * radius * rearFeather - u * 0.036;
    pos.setXYZ(i, x, y, z);
    // Keep upright tail pure snowy white from the dorsal region of bodyColorMap
    uv.setXY(i, 0.25 + sx * 0.06, 0.18 + u * 0.25);
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts a shaggy wirehaired leg or neck column with directional rear/outer feathering tufts
 * and clean circumferential UVs (`u` around circumference, `v` from bottom to top).
 */
function createSculptedLegSegmentGeometry(
  rxTop: number,
  rxBot: number,
  length: number,
  featherBack: number,
  vTop = 1.0,
  vBot = 0.45,
  cleanCoatUV = false,
): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 20, 16);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;

  for (let i = 0; i < pos.count; i++) {
    const sx = pos.getX(i);
    const sy = pos.getY(i);
    const sz = pos.getZ(i);

    const uDown = (1 - sy) * 0.5; // 0 = top .. 1 = bottom
    const angle = Math.atan2(sz, sx);
    const shagTuft =
      1 +
      0.065 *
        Math.sin(uDown * 26.0 + angle * 5.0) *
        Math.sin(uDown * Math.PI) *
        (sz < 0.2 ? 1.25 : 0.7);
    const r = THREE.MathUtils.lerp(rxTop, rxBot, Math.pow(uDown, 0.85)) * shagTuft;
    const rearFluff = sz < 0 ? 1 + featherBack * Math.sin(uDown * Math.PI) * (-sz) : 1;
    const x = sx * r;
    const y = sy * (length * 0.5);
    const z = sz * r * 1.1 * rearFluff;
    pos.setXYZ(i, x, y, z);

    if (cleanCoatUV) {
      uv.setXY(i, 0.25 + sx * 0.08, 0.72 + sy * 0.12);
    } else {
      let uCirc = Math.atan2(sz, sx) / (Math.PI * 2);
      if (uCirc < 0) uCirc += 1;
      uv.setXY(i, uCirc, THREE.MathUtils.lerp(vTop, vBot, uDown));
    }
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts Udo's muscular, shaggy upper hind thigh & breeching matching the photo:
 * sweeps forward from hip (0, 0, 0) to the rounded stifle knee (0, -0.235, +0.068)
 * while flaring backward into shaggy wirehaired hamstring breechings (dirty-grey shaded on inner/rear edge).
 */
function createHindThighGeometry(): THREE.BufferGeometry {
  const spine = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.032, -0.014),
    new THREE.Vector3(0, -0.072, 0.014),
    new THREE.Vector3(0, -0.165, 0.048),
    new THREE.Vector3(0, -0.242, 0.068),
  ]);

  const lenSegs = 18;
  const ringSegs = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();

  for (let i = 0; i <= lenSegs; i++) {
    const s = i / lenSegs; // 0 = hip top .. 1 = stifle knee
    spine.getPointAt(s, pt);
    const capFade =
      s < 0.08
        ? Math.sin((s / 0.08) * Math.PI * 0.5)
        : s > 0.9
          ? Math.cos(((s - 0.9) / 0.1) * Math.PI * 0.5) * 0.72 + 0.28 * (1 - (s - 0.9) / 0.1)
          : 1.0;

    const rx = THREE.MathUtils.lerp(0.094, 0.056, Math.pow(s, 0.92)) * Math.max(0.14, capFade);
    const rzFront = THREE.MathUtils.lerp(0.092, 0.062, Math.pow(s, 0.85)) * Math.max(0.14, capFade);
    // Broad shaggy rear hamstring breeching curve matching the photo
    const breechingFluff = 0.052 * Math.sin(Math.pow(s, 0.78) * Math.PI);
    const rzBack =
      (THREE.MathUtils.lerp(0.118, 0.064, Math.pow(s, 0.95)) + breechingFluff) *
      Math.max(0.14, capFade);

    for (let j = 0; j <= ringSegs; j++) {
      const uCirc = j / ringSegs;
      const theta = uCirc * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta); // +1 front stifle, -1 rear hamstring breeching

      const shagWave =
        1 +
        (sinT < 0 ? 0.095 : 0.045) *
          Math.sin(s * 24.0 + theta * 5.0) *
          Math.sin(s * Math.PI);

      const x = pt.x + cosT * rx * shagWave;
      const y = pt.y - (sinT < -0.35 ? (-sinT - 0.35) * 0.022 * Math.sin(s * Math.PI) : 0);
      const z = pt.z + sinT * (sinT >= 0 ? rzFront : rzBack) * shagWave;

      positions.push(x, y, z);
      uvs.push(uCirc, THREE.MathUtils.lerp(0.96, 0.48, s));
    }
  }

  const stride = ringSegs + 1;
  for (let i = 0; i < lenSegs; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpts Udo's true canine lower hind leg (tibia/crus sweeping backward from stifle (0,0,0)
 * to the projecting hock heel at (0, -0.162, -0.104), then dropping vertically down the rear pastern
 * to the ankle at (0, -0.302, -0.084)), matching the photo's classic terrier hind-leg angulation.
 */
function createHindCrusPasternGeometry(): THREE.BufferGeometry {
  const spine = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.014, 0.004),
    new THREE.Vector3(0, -0.082, -0.052),
    new THREE.Vector3(0, -0.162, -0.102), // Hock joint (heel)
    new THREE.Vector3(0, -0.236, -0.094),
    new THREE.Vector3(0, -0.304, -0.082), // Rear ankle above paw
  ]);

  const lenSegs = 20;
  const ringSegs = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const pt = new THREE.Vector3();

  for (let i = 0; i <= lenSegs; i++) {
    const s = i / lenSegs; // 0 = stifle .. 0.52 = hock .. 1.0 = ankle
    spine.getPointAt(s, pt);
    const capFade =
      s < 0.06
        ? Math.sin((s / 0.06) * Math.PI * 0.5) * 0.7 + 0.3
        : s > 0.94
          ? Math.cos(((s - 0.94) / 0.06) * Math.PI * 0.5) * 0.65 + 0.35
          : 1.0;

    // Muscular upper gaskin tapering gracefully into slender wiry rear pastern below the hock
    const baseR =
      s < 0.52
        ? THREE.MathUtils.lerp(0.056, 0.044, s / 0.52)
        : THREE.MathUtils.lerp(0.044, 0.036, (s - 0.52) / 0.48);
    // Distinct hock heel definition & shaggy hock tuft right at s ≈ 0.50
    const hockHeel = 0.018 * Math.exp(-Math.pow((s - 0.5) / 0.11, 2));

    for (let j = 0; j <= ringSegs; j++) {
      const uCirc = j / ringSegs;
      const theta = uCirc * Math.PI * 2;
      const cosT = Math.cos(theta);
      const sinT = Math.sin(theta);

      const shag = 1 + 0.06 * Math.sin(s * 28.0 + theta * 5.0) * Math.sin(s * Math.PI);
      const rx = baseR * capFade * shag;
      const rz = (baseR * 1.12 + (sinT < 0 ? hockHeel * (-sinT) : 0)) * capFade * shag;

      positions.push(pt.x + cosT * rx, pt.y, pt.z + sinT * rz);
      uvs.push(uCirc, THREE.MathUtils.lerp(0.52, 0.08, s));
    }
  }

  const stride = ringSegs + 1;
  for (let i = 0; i < lenSegs; i++) {
    for (let j = 0; j < ringSegs; j++) {
      const a = i * stride + j;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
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
      normalScale: number;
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
            normalMap: tex.wireNormalMap,
            normalScale: new THREE.Vector2(opts.normalScale * 0.78, opts.normalScale * 0.78),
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
          emissiveMap: tex.bodyColorMap && opts.emissiveMap ? opts.emissiveMap : undefined,
          normalMap: tex.wireNormalMap,
          normalScale: new THREE.Vector2(opts.normalScale, opts.normalScale),
          bumpMap: tex.wireBumpMap,
          bumpScale: opts.bumpScale,
          roughnessMap: opts.useRoughMap ? tex.roughnessMap : undefined,
          color: opts.color,
          emissive: opts.emissive,
          emissiveIntensity: opts.emissiveIntensity,
          roughness: opts.roughness,
          metalness: 0.0,
          sheen: 0.42,
          sheenRoughness: 0.88,
          sheenColor: new THREE.Color(opts.sheenColor),
        }),
      );
    };

    const bodyCoatMat = makeFurMaterial({
      map: tex.bodyColorMap,
      emissiveMap: tex.bodyColorMap,
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.14,
      normalScale: 0.96,
      bumpScale: 0.032,
      roughness: 0.94,
      sheenColor: 0xf4f4f0,
      useRoughMap: true,
    });

    const legCoatMat = makeFurMaterial({
      map: tex.legColorMap,
      emissiveMap: tex.legColorMap,
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.13,
      normalScale: 0.92,
      bumpScale: 0.03,
      roughness: 0.94,
      sheenColor: 0xf0f0ed,
      useRoughMap: true,
    });

    const headCoatMat = makeFurMaterial({
      map: tex.headColorMap,
      emissiveMap: tex.headColorMap,
      color: 0xffffff,
      emissive: 0xffffff,
      emissiveIntensity: 0.14,
      normalScale: 0.9,
      bumpScale: 0.028,
      roughness: 0.93,
      sheenColor: 0xf5f5f2,
      useRoughMap: true,
    });

    const earMat = makeFurMaterial({
      map: tex.earColorMap,
      color: 0xffffff,
      emissive: 0x0d0e10,
      emissiveIntensity: 0.08,
      normalScale: 0.68,
      bumpScale: 0.02,
      roughness: 0.89,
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
    const shadowGeo = this.trackGeo(new THREE.PlaneGeometry(1.02, 1.64));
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

    // Athletic leggy wirehaired terrier stance matching the photo (paws rest flush at y = 0)
    this.bodyPivot.position.set(0, 0.585, 0);
    this.root.add(this.bodyPivot);

    // 1. Straight-backed wirehaired Jack Russell torso + dirty-grey shaggy lower belly locks + zig-zag chest ruff
    const torsoMesh = makeMesh(createPuppyBodyGeometry(), bodyCoatMat);
    torsoMesh.position.set(0, 0.01, -0.01);
    this.bodyPivot.add(torsoMesh);

    const neckColumn = makeMesh(
      createSculptedLegSegmentGeometry(0.132, 0.162, 0.255, 0.24, 1.0, 0.6, true),
      bodyCoatMat,
    );
    neckColumn.rotation.x = 0.44;
    neckColumn.position.set(0, 0.145, 0.352);
    this.bodyPivot.add(neckColumn);

    // Layered zig-zag shaggy front chest / prosternum fur locks (where the cutout photo has prominent chest zig-zags)
    const chestRuff = makeMesh(
      createSculptedFurLockGeometry(0.114, 0.126, 0.102, 0.46, -0.016, 'clean'),
      bodyCoatMat,
    );
    chestRuff.position.set(0, 0.032, 0.418);
    chestRuff.rotation.x = 0.34;
    this.bodyPivot.add(chestRuff);

    const sharedChestTuftGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.048, 0.074, 0.04, 0.09, -0.016, 'clean'),
    );
    const chestTuftConfigs = [
      { x: 0, y: 0.105, z: 0.448, rx: 1.12, ry: 0.06, rz: -0.08, s: 0.9 },
      { x: -0.036, y: 0.058, z: 0.468, rx: 1.24, ry: -0.22, rz: 0.12, s: 0.96 },
      { x: 0.036, y: 0.058, z: 0.468, rx: 1.24, ry: 0.22, rz: -0.12, s: 0.96 },
      { x: -0.022, y: 0.004, z: 0.478, rx: 1.42, ry: -0.14, rz: -0.09, s: 1.04 },
      { x: 0.024, y: -0.012, z: 0.476, rx: 1.48, ry: 0.16, rz: 0.1, s: 1.02 },
      { x: 0, y: -0.062, z: 0.462, rx: 1.64, ry: -0.05, rz: 0.07, s: 0.98 },
      { x: -0.024, y: -0.112, z: 0.432, rx: 1.84, ry: -0.18, rz: 0.12, s: 0.9 },
      { x: 0.022, y: -0.116, z: 0.428, rx: 1.88, ry: 0.18, rz: -0.12, s: 0.88 },
    ];
    for (const ct of chestTuftConfigs) {
      const tuft = new THREE.Mesh(sharedChestTuftGeo, bodyCoatMat);
      tuft.castShadow = enableShadows;
      tuft.receiveShadow = false;
      tuft.position.set(ct.x, ct.y, ct.z);
      tuft.rotation.set(ct.rx, ct.ry, ct.rz);
      tuft.scale.setScalar(ct.s);
      this.bodyPivot.add(tuft);
    }

    // Hanging scruffy pointed dirty-grey lower belly fringe tufts + ragged white flank-over-belly wirehair wisps
    const sharedDirtyBellyTuftGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.052, 0.068, 0.044, 0.08, -0.015, 'dirty-belly'),
    );
    const sharedScruffWispGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.024, 0.054, 0.024, 0.07, -0.012, 'clean'),
    );
    const bellyFringeZ = [0.27, 0.2, 0.13, 0.06, -0.01, -0.08, -0.15];
    for (let bi = 0; bi < bellyFringeZ.length; bi++) {
      const bz = bellyFringeZ[bi];
      const alt = bi % 2 === 0 ? 1 : -1;
      const bx = alt * (0.022 + (bi % 3) * 0.008);
      const by = -0.171 + (bi >= 5 ? (bi - 4) * 0.011 : 0);
      const bellyTuft = new THREE.Mesh(sharedDirtyBellyTuftGeo, bodyCoatMat);
      bellyTuft.castShadow = false;
      bellyTuft.receiveShadow = false;
      bellyTuft.position.set(bx, by, bz);
      bellyTuft.rotation.set(Math.PI + 0.22 + (bi % 3) * 0.06, alt * 0.12, alt * 0.14);
      bellyTuft.scale.setScalar(0.88 + (bi % 3) * 0.08);
      this.bodyPivot.add(bellyTuft);
    }

    // Tousled broken-coat flank, shoulder, scruff & croup wirehair cowlick wisps (breaks smooth CG edges without changing body shape)
    const bodyScruffWisps = [
      // White lower-flank wirehair locks jaggedly overhanging the dirty grey belly on both sides
      { x: 0.148, y: -0.052, z: 0.22, rx: 2.68, ry: 0.22, rz: -0.34, s: 1.0 },
      { x: -0.148, y: -0.052, z: 0.22, rx: 2.68, ry: -0.22, rz: 0.34, s: 1.0 },
      { x: 0.154, y: -0.064, z: 0.08, rx: 2.74, ry: 0.18, rz: -0.28, s: 1.05 },
      { x: -0.154, y: -0.064, z: 0.08, rx: 2.74, ry: -0.18, rz: 0.28, s: 1.05 },
      { x: 0.142, y: -0.058, z: -0.06, rx: 2.72, ry: 0.2, rz: -0.3, s: 0.96 },
      { x: -0.142, y: -0.058, z: -0.06, rx: 2.72, ry: -0.2, rz: 0.3, s: 0.96 },
      { x: 0.132, y: -0.036, z: -0.2, rx: 2.62, ry: 0.24, rz: -0.32, s: 0.9 },
      { x: -0.132, y: -0.036, z: -0.2, rx: 2.62, ry: -0.24, rz: 0.32, s: 0.9 },
      // Rough dorsal nape/withers & croup wirehair cowlicks along the straight terrier backline
      { x: 0.014, y: 0.228, z: 0.33, rx: -0.92, ry: 0.1, rz: -0.16, s: 0.86 },
      { x: -0.016, y: 0.194, z: 0.2, rx: -1.14, ry: -0.08, rz: 0.14, s: 0.82 },
      { x: 0.012, y: 0.184, z: 0.02, rx: -1.22, ry: 0.06, rz: -0.12, s: 0.78 },
      { x: -0.014, y: 0.186, z: -0.18, rx: -1.18, ry: -0.08, rz: 0.12, s: 0.8 },
      { x: 0.0, y: 0.188, z: -0.34, rx: -1.04, ry: 0.0, rz: 0.08, s: 0.84 },
    ];
    for (const sw of bodyScruffWisps) {
      const wisp = new THREE.Mesh(sharedScruffWispGeo, bodyCoatMat);
      wisp.castShadow = false;
      wisp.receiveShadow = false;
      wisp.position.set(sw.x, sw.y, sw.z);
      wisp.rotation.set(sw.rx, sw.ry, sw.rz);
      wisp.scale.setScalar(sw.s);
      this.bodyPivot.add(wisp);
    }

    // 2. Tousled Shaggy Jack Russell Terrier Head — charcoal-grizzle eye/temple patches, wispy white blaze & scruffy muzzle
    this.headPivot.position.set(0, 0.278, 0.412);
    this.headPivot.scale.set(0.96, 1.03, 1.02);
    this.bodyPivot.add(this.headPivot);

    const headMesh = makeMesh(createPuppyHeadGeometry(), headCoatMat);
    headMesh.position.set(0, 0.018, 0.042);
    this.headPivot.add(headMesh);

    // Scruffy wirehaired terrier muzzle furnishings, spiky beard wisps & cheek ruff locks
    const sharedMuzzleCushionGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.056, 0.056, 0.084, 0.48, -0.008, 'clean'),
    );
    const sharedCheekWispGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.026, 0.054, 0.03, 0.09, -0.012, 'clean'),
    );
    for (const side of [-1, 1]) {
      const muzzleCushion = new THREE.Mesh(sharedMuzzleCushionGeo, bodyCoatMat);
      muzzleCushion.castShadow = enableShadows;
      muzzleCushion.receiveShadow = false;
      muzzleCushion.position.set(side * 0.043, -0.014, 0.214);
      muzzleCushion.rotation.set(0.12, side * 0.2, side * -0.14);
      this.headPivot.add(muzzleCushion);

      // Scruffy outward-splayed muzzle furnishings & jaw beard wisps (authentic rough Jack Russell face)
      const beardWisps = [
        { x: side * 0.084, y: -0.036, z: 0.132, rx: 2.62, ry: side * 0.26, rz: side * 0.46, s: 1.02 },
        { x: side * 0.072, y: -0.05, z: 0.194, rx: 2.48, ry: side * 0.34, rz: side * 0.38, s: 0.92 },
        { x: side * 0.054, y: -0.058, z: 0.246, rx: 2.34, ry: side * 0.28, rz: side * 0.28, s: 0.82 },
        { x: side * 0.104, y: 0.014, z: 0.068, rx: 2.15, ry: side * 0.42, rz: side * 0.56, s: 0.88 },
      ];
      for (const bw of beardWisps) {
        const wisp = new THREE.Mesh(sharedCheekWispGeo, bodyCoatMat);
        wisp.castShadow = false;
        wisp.receiveShadow = false;
        wisp.position.set(bw.x, bw.y, bw.z);
        wisp.rotation.set(bw.rx, bw.ry, bw.rz);
        wisp.scale.setScalar(bw.s);
        this.headPivot.add(wisp);
      }
    }

    // Tousled wirehaired crown cowlick tufts matching the spiky top-of-head hair in the cutout photo
    for (const ct of [
      { x: 0, y: 0.204, z: 0.058, rx: -0.44, rz: 0.04, s: 1.0 },
      { x: -0.034, y: 0.194, z: 0.044, rx: -0.36, rz: 0.34, s: 0.86 },
      { x: 0.034, y: 0.194, z: 0.044, rx: -0.36, rz: -0.34, s: 0.86 },
    ]) {
      const crownWisp = new THREE.Mesh(sharedScruffWispGeo, bodyCoatMat);
      crownWisp.castShadow = false;
      crownWisp.receiveShadow = false;
      crownWisp.position.set(ct.x, ct.y, ct.z);
      crownWisp.rotation.set(ct.rx, 0, ct.rz);
      crownWisp.scale.setScalar(ct.s);
      this.headPivot.add(crownWisp);
    }

    // Glossy jet-black puppy button nose
    const nose = makeMesh(createPuppyNoseGeometry(), noseMat);
    nose.position.set(0, 0.016, 0.310);
    this.headPivot.add(nose);

    // Soulful deep-set almond chestnut puppy eyes with sculpted dark eyelid rims & furry brow contours
    // matching Udo in Chess Angel's video (no protruding glossy black puppet buttons)
    const eyeRadius = 0.034;
    const sharedEyeGeo = this.trackGeo(createPuppyEyeGeometry(eyeRadius));
    const sharedGlintSoftGeo = this.trackGeo(createFlushEyeGlintGeometry(eyeRadius, 0.105));
    const sharedBrowTuftGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.033, 0.014, 0.019, 0.42, -0.005),
    );
    const sharedUnderEyeTuftGeo = this.trackGeo(
      createSculptedFurLockGeometry(0.026, 0.010, 0.015, 0.46, -0.004),
    );

    for (const side of [-1, 1]) {
      const eyeGroup = new THREE.Group();
      eyeGroup.position.set(side * 0.067, 0.069, 0.161);
      eyeGroup.rotation.y = side * 0.25;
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

      // Expressive scruffy wirehair terrier eyebrow wisps overhanging the upper lid
      const browTuft = new THREE.Mesh(sharedBrowTuftGeo, earMat);
      browTuft.position.set(side * 0.004, 0.035, 0.017);
      browTuft.rotation.set(0.22, side * 0.14, side * -0.24);
      eyeGroup.add(browTuft);

      const browWisp = new THREE.Mesh(sharedScruffWispGeo, bodyCoatMat);
      browWisp.position.set(side * -0.012, 0.04, 0.018);
      browWisp.rotation.set(0.85, side * -0.16, side * -0.22);
      browWisp.scale.setScalar(0.56);
      eyeGroup.add(browWisp);

      // Subtle under-eye fur contour blending the lower lid smoothly into the charcoal eye patch
      const underEyeTuft = new THREE.Mesh(sharedUnderEyeTuftGeo, earMat);
      underEyeTuft.position.set(side * 0.006, -0.028, 0.012);
      underEyeTuft.rotation.set(-0.1, side * 0.15, side * 0.14);
      eyeGroup.add(underEyeTuft);
    }

    // Articulated fluffy white lower jaw + scruffy chin goatees + happy rosy-pink puppy tongue
    this.jawPivot.position.set(0, -0.052, 0.138);
    this.headPivot.add(this.jawPivot);

    const lowerJawBeard = makeMesh(
      createSculptedFurLockGeometry(0.056, 0.044, 0.098, 0.56, 0),
      bodyCoatMat,
    );
    lowerJawBeard.position.set(0, -0.022, 0.088);
    this.jawPivot.add(lowerJawBeard);

    for (const chinSide of [-1, 0, 1]) {
      const chinWisp = new THREE.Mesh(sharedScruffWispGeo, bodyCoatMat);
      chinWisp.position.set(chinSide * 0.024, -0.046, 0.105 - Math.abs(chinSide) * 0.014);
      chinWisp.rotation.set(2.54, chinSide * 0.16, chinSide * 0.24);
      chinWisp.scale.setScalar(chinSide === 0 ? 0.72 : 0.66);
      this.jawPivot.add(chinWisp);
    }

    const mouthBed = makeMesh(new THREE.SphereGeometry(0.044, 10, 8), mouthInnerMat, false);
    mouthBed.scale.set(0.82, 0.4, 1.26);
    mouthBed.position.set(0, 0.001, 0.082);
    this.jawPivot.add(mouthBed);

    this.tongueMesh = makeMesh(createSculptedTongueGeometry(), tongueMat, false);
    this.tongueMesh.position.set(0, 0.005, 0.062);
    this.jawPivot.add(this.tongueMesh);

    // 3. Cute High-Set Folded Dark Charcoal V-Ears
    const buildPuppyEar = (side: number, pivot: THREE.Group) => {
      pivot.position.set(side * 0.102, 0.164, 0.018);
      const earFlap = makeMesh(createPuppyButtonEarGeometry(side), earMat);
      pivot.add(earFlap);
      this.headPivot.add(pivot);
    };
    buildPuppyEar(-1, this.earLeftPivot);
    buildPuppyEar(1, this.earRightPivot);

    // 4. Upright Docked Shaggy White Terrier "Carrot" Tail matching the photo + rough wirehair tail wisps
    this.tailPivot.position.set(0, 0.162, -0.432);
    this.bodyPivot.add(this.tailPivot);

    const tailMesh = makeMesh(createPuppyTailGeometry(), bodyCoatMat);
    this.tailPivot.add(tailMesh);

    for (const tw of [
      { x: 0, y: 0.095, z: -0.042, rx: -0.58, rz: 0, s: 0.74 },
      { x: 0.026, y: 0.145, z: -0.032, rx: -0.42, rz: -0.28, s: 0.66 },
      { x: -0.026, y: 0.145, z: -0.032, rx: -0.42, rz: 0.28, s: 0.66 },
    ]) {
      const tailWisp = new THREE.Mesh(sharedScruffWispGeo, bodyCoatMat);
      tailWisp.position.set(tw.x, tw.y, tw.z);
      tailWisp.rotation.set(tw.rx, 0, tw.rz);
      tailWisp.scale.setScalar(tw.s);
      this.tailPivot.add(tailWisp);
    }

    // 5. Photo-Matched Shaggy Terrier Forelegs & Angulated Stifle-to-Hock Hind Legs (soles rest flush at y = 0)
    const sharedFrontUpper = this.trackGeo(
      createSculptedLegSegmentGeometry(0.078, 0.058, 0.29, 0.34, 0.95, 0.48, false),
    );
    const sharedFrontLower = this.trackGeo(
      createSculptedLegSegmentGeometry(0.057, 0.045, 0.275, 0.3, 0.5, 0.06, false),
    );
    const sharedHindThigh = this.trackGeo(createHindThighGeometry());
    const sharedHindCrusPastern = this.trackGeo(createHindCrusPasternGeometry());
    const sharedLegShagTuft = this.trackGeo(
      createSculptedFurLockGeometry(0.032, 0.062, 0.034, 0.09, -0.014, 'dirty-belly'),
    );
    const sharedFrontFeatherTuft = this.trackGeo(
      createSculptedFurLockGeometry(0.026, 0.056, 0.028, 0.09, -0.012, 'clean'),
    );
    const sharedPawMain = this.trackGeo(
      createSculptedFurLockGeometry(0.062, 0.04, 0.076, 0.78, 0, 'clean'),
    );
    const sharedToeGeo = this.trackGeo(new THREE.SphereGeometry(0.019, 8, 6));
    const sharedSolePad = this.trackGeo(new THREE.SphereGeometry(0.042, 8, 6));

    const buildFrontTerrierLeg = (x: number, y: number, z: number): TerrierLegRig => {
      const hip = new THREE.Group();
      hip.position.set(x, y, z);
      this.bodyPivot.add(hip);

      const upper = new THREE.Mesh(sharedFrontUpper, legCoatMat);
      upper.castShadow = enableShadows;
      upper.receiveShadow = false;
      upper.position.set(0, -0.128, 0);
      hip.add(upper);

      // Scruffy rear elbow & upper-forearm wirehair feathering wisps matching the zig-zag foreleg edge in the photo
      for (const ft of [
        { oy: -0.078, oz: -0.058, rx: -2.48, s: 1.0 },
        { oy: -0.165, oz: -0.05, rx: -2.56, s: 0.88 },
      ]) {
        const elbowTuft = new THREE.Mesh(sharedFrontFeatherTuft, bodyCoatMat);
        elbowTuft.position.set(Math.sign(x) * 0.015, ft.oy, ft.oz);
        elbowTuft.rotation.set(ft.rx, 0, Math.sign(x) * 0.18);
        elbowTuft.scale.setScalar(ft.s);
        hip.add(elbowTuft);
      }

      const shin = new THREE.Group();
      shin.position.set(0, -0.255, 0);
      hip.add(shin);

      const lower = new THREE.Mesh(sharedFrontLower, legCoatMat);
      lower.castShadow = enableShadows;
      lower.receiveShadow = false;
      lower.position.set(0, -0.124, 0.006);
      shin.add(lower);

      const pasternFeather = new THREE.Mesh(sharedFrontFeatherTuft, legCoatMat);
      pasternFeather.position.set(Math.sign(x) * 0.01, -0.115, -0.04);
      pasternFeather.rotation.set(-2.6, 0, Math.sign(x) * 0.14);
      pasternFeather.scale.setScalar(0.78);
      shin.add(pasternFeather);

      const paw = new THREE.Mesh(sharedPawMain, legCoatMat);
      paw.castShadow = enableShadows;
      paw.receiveShadow = false;
      paw.position.set(0, -0.252, 0.028);
      shin.add(paw);

      for (const ang of [-0.36, -0.12, 0.12, 0.36]) {
        const tx = Math.sin(ang) * 0.044;
        const tz = 0.066 + Math.cos(ang) * 0.018;
        const toe = new THREE.Mesh(sharedToeGeo, legCoatMat);
        toe.scale.set(0.94, 0.86, 1.22);
        toe.position.set(tx, -0.262, tz);
        toe.rotation.y = ang;
        shin.add(toe);
      }

      const solePad = new THREE.Mesh(sharedSolePad, pawPadMat);
      solePad.scale.set(0.9, 0.26, 1.04);
      solePad.position.set(0, -0.274, 0.03);
      shin.add(solePad);

      return { hip, shin };
    };

    const buildHindTerrierLeg = (x: number, y: number, z: number): TerrierLegRig => {
      const hip = new THREE.Group();
      hip.position.set(x, y, z);
      this.bodyPivot.add(hip);

      // Broad muscular shaggy upper thigh curving forward to stifle & wide backward at hamstring breeching
      const thigh = new THREE.Mesh(sharedHindThigh, legCoatMat);
      thigh.castShadow = enableShadows;
      thigh.receiveShadow = false;
      hip.add(thigh);

      // Dirty-grey shaggy inner/rear hamstring breeching tufts + outer thigh wirehair wisps (seen in the photo)
      for (const bt of [
        { ox: -Math.sign(x) * 0.014, oy: -0.125, oz: -0.082, rx: -2.62, rz: -Math.sign(x) * 0.12, dirty: true, s: 1.02 },
        { ox: -Math.sign(x) * 0.012, oy: -0.188, oz: -0.056, rx: -2.7, rz: -Math.sign(x) * 0.1, dirty: true, s: 0.92 },
        { ox: Math.sign(x) * 0.058, oy: -0.118, oz: -0.018, rx: 2.68, rz: -Math.sign(x) * 0.34, dirty: false, s: 0.86 },
      ]) {
        const breechTuft = new THREE.Mesh(bt.dirty ? sharedLegShagTuft : sharedFrontFeatherTuft, bodyCoatMat);
        breechTuft.position.set(bt.ox, bt.oy, bt.oz);
        breechTuft.rotation.set(bt.rx, 0, bt.rz);
        breechTuft.scale.setScalar(bt.s);
        hip.add(breechTuft);
      }

      // Stifle (knee) pivot positioned forward at (0, -0.235, +0.068)
      const shin = new THREE.Group();
      shin.position.set(0, -0.235, 0.068);
      hip.add(shin);

      // Angulated tibia/crus sweeping back to the hock (-0.162, -0.102) + vertical rear pastern down to (-0.304, -0.082)
      const crusPastern = new THREE.Mesh(sharedHindCrusPastern, legCoatMat);
      crusPastern.castShadow = enableShadows;
      crusPastern.receiveShadow = false;
      shin.add(crusPastern);

      // Rough wirehair hock tuft right behind the heel bend
      const hockWisp = new THREE.Mesh(sharedFrontFeatherTuft, legCoatMat);
      hockWisp.position.set(Math.sign(x) * 0.008, -0.162, -0.118);
      hockWisp.rotation.set(-2.52, 0, Math.sign(x) * 0.12);
      hockWisp.scale.setScalar(0.76);
      shin.add(hockWisp);

      const paw = new THREE.Mesh(sharedPawMain, legCoatMat);
      paw.castShadow = enableShadows;
      paw.receiveShadow = false;
      paw.position.set(0, -0.304, -0.056);
      shin.add(paw);

      for (const ang of [-0.35, -0.12, 0.12, 0.35]) {
        const tx = Math.sin(ang) * 0.042;
        const tz = -0.018 + Math.cos(ang) * 0.018;
        const toe = new THREE.Mesh(sharedToeGeo, legCoatMat);
        toe.scale.set(0.92, 0.86, 1.2);
        toe.position.set(tx, -0.313, tz);
        toe.rotation.y = ang;
        shin.add(toe);
      }

      const solePad = new THREE.Mesh(sharedSolePad, pawPadMat);
      solePad.scale.set(0.88, 0.26, 1.02);
      solePad.position.set(0, -0.324, -0.054);
      shin.add(solePad);

      return { hip, shin };
    };

    this.legFL = buildFrontTerrierLeg(-0.124, -0.045, 0.292);
    this.legFR = buildFrontTerrierLeg(0.124, -0.045, 0.292);
    this.legBL = buildHindTerrierLeg(-0.132, -0.015, -0.318);
    this.legBR = buildHindTerrierLeg(0.132, -0.015, -0.318);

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

    // Lively terrier bounding bounce & natural gallop pitch
    const gallopBounce = Math.abs(Math.sin(phase * 0.5)) * 0.068 * (1 - 0.55 * leapPoseFactor);
    this.bodyPivot.position.y = 0.585 + gallopBounce;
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
