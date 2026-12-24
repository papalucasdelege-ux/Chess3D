import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Chess } from 'chess.js';
import {
  BOARD_SKINS,
  LIGHTING_MOODS,
  createContactShadowTexture,
  createEmbossedCoordinateMaps,
  createProceduralPbrMaps,
  type WoodFigureStyle,
} from './skins';
import {
  buildSculptedPiece,
  createPieceGeometryCache,
  disposePieceGeometryCache,
  type PieceMaterialSet,
} from './pieceFactory';
import { WildDogActor } from './wildDog';
import { MiniHamsterActor } from './miniHamsters';
import { OpeningFlowchart3D } from './openingFlowchart3D';
import { CalcPureTree3D } from './calcPureTree3D';
import { soundEngine } from './sound';
import type {
  BoardSkinId,
  BotSearchReport,
  CameraPreset,
  LightingMood,
  PieceColor,
  PieceType,
  SearchTreeEdge,
} from '../shared/types';
import {
  ANGEL_VOID_SIZE_TIERS,
  type AngelVoidTierClasses,
  type UpperRightVoidSpec,
} from '../utils/deviceLayout';

function getAngelTierRightSpanPx(tier: AngelVoidTierClasses): number {
  const cls = tier.asidePositionClass;
  let rightInsetPx = 12;
  if (cls.includes('right-4')) rightInsetPx = 16;
  else if (cls.includes('right-3.5')) rightInsetPx = 14;
  else if (cls.includes('right-3')) rightInsetPx = 12;
  else if (cls.includes('right-2.5')) rightInsetPx = 10;
  else if (cls.includes('right-2')) rightInsetPx = 8;
  else if (cls.includes('right-1.5')) rightInsetPx = 6;
  else if (cls.includes('right-1')) rightInsetPx = 4;
  return rightInsetPx + tier.portraitWidthPx;
}

function pickLandscapeAngelTierForBoard(
  w: number,
  h: number,
  boardWidthPx: number,
): {
  tier: AngelVoidTierClasses;
  rightSpanPx: number;
  angelLeftX: number;
  bestVoidH: number;
  targetHeightPx: number;
} {
  const voidTopPx = w < 768 ? 26 : 32;
  const bestVoidH = Math.max(140, Math.min(h - 12, Math.round(h * 0.97)) - voidTopPx);
  const targetHeightPx = Math.round(bestVoidH * 0.97);
  // Require >= 16px total horizontal breathing room (at least 8px left margin + 8px gap to Angel's modal)
  const maxAllowedSpan = w - boardWidthPx - 16;

  let chosen = ANGEL_VOID_SIZE_TIERS[0];
  for (let i = ANGEL_VOID_SIZE_TIERS.length - 1; i >= 1; i--) {
    const t = ANGEL_VOID_SIZE_TIERS[i];
    const span = getAngelTierRightSpanPx(t);
    if (span <= maxAllowedSpan && targetHeightPx >= t.minHeightPx) {
      chosen = t;
      break;
    }
  }
  const rightSpanPx = getAngelTierRightSpanPx(chosen);
  return {
    tier: chosen,
    rightSpanPx,
    angelLeftX: Math.max(0, w - rightSpanPx),
    bestVoidH,
    targetHeightPx,
  };
}

export interface SuggestionArrow {
  from: string;
  to: string;
  kind: 'primary' | 'secondary' | 'branch' | 'trial-1' | 'trial-2' | 'trial-3' | 'fork';
  opacityScale?: number;
  customColorHex?: number;
}

export interface SpeechPieceHighlight {
  square: string;
  role: 'danger' | 'attacker';
}

export interface SceneVisualState {
  fen: string;
  selectedSquare: string | null;
  legalTargets: { square: string; isCapture: boolean }[];
  lastMove: { from: string; to: string } | null;
  checkSquare: string | null;
  bestMoveArrow: { from: string; to: string } | null;
  suggestionArrows?: SuggestionArrow[];
  speechHighlights?: SpeechPieceHighlight[];
  showCoordinates: boolean;
  pendingPromotionStep?: { from: string; to: string; color: PieceColor } | null;
}

interface ActivePieceAnim {
  obj: THREE.Group;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  origQuat: THREE.Quaternion;
  elapsed: number;
  duration: number;
  arcHeight: number;
  /** Optional subtle forward lean into the strike during a capture slide */
  strikeLeanRad?: number;
  strikeLeanAxis?: THREE.Vector3;
}

interface CaptureSweepAnim {
  obj: THREE.Group;
  contactShadow: THREE.Object3D | null;
  origQuat: THREE.Quaternion;
  startPos: THREE.Vector3;
  controlPos: THREE.Vector3;
  endPos: THREE.Vector3;
  tiltAxis: THREE.Vector3;
  maxTiltRad: number;
  spinYawRad: number;
  peakLiftY: number;
  delay: number;
  elapsed: number;
  duration: number;
  targetScale: number;
  /** Corresponding static piece in capturedGroup, hidden until the flying piece lands */
  revealGraveyardMesh: THREE.Group | null;
}

interface TippedPieceAnim {
  group: THREE.Group;
  contactShadow: THREE.Object3D | null;
  baseRadius: number;
  lipHeight: number;
  headRadius: number;
  headHeight: number;
  origPos: THREE.Vector3;
  origQuat: THREE.Quaternion;
  fallAxis: THREE.Vector3;
  pushDir: THREE.Vector3;
  fallAngle: number;
  targetFallAngle: number;
  fallVel: number;
  nudgeDist: number;
  nudgeCurrent: number;
  spinYaw: number;
  bounces: number;
  recoverDelay: number;
  recoverStartAngle: number;
  recoverStartNudge: number;
}

interface WobblePieceAnim {
  group: THREE.Group;
  origPos: THREE.Vector3;
  origQuat: THREE.Quaternion;
  pushDir: THREE.Vector3;
  axis: THREE.Vector3;
  baseRadius: number;
  age: number;
  duration: number;
  amplitude: number;
}

interface BoardSquareTileRecord {
  mesh: THREE.Mesh;
  file: number;
  rank: number;
  square: string;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  radialDist: number;
  radialNorm: number;
  angle: number;
  waveAxisX: number;
  waveAxisZ: number;
  sideDirX: number;
  sideDirZ: number;
  sideSpeed: number;
  sideImpulse: number;
  loftVelY: number;
  releaseDelay: number;
  swayPhase: number;
  swayAmpX: number;
  swayAmpZ: number;
  tumbleVelX: number;
  tumbleVelY: number;
  tumbleVelZ: number;
}

interface ResignFallingFigureRecord {
  group: THREE.Group;
  contactShadow: THREE.Object3D | null;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  radialDist: number;
  radialNorm: number;
  angle: number;
  waveAxisX: number;
  waveAxisZ: number;
  sideDirX: number;
  sideDirZ: number;
  sideSpeed: number;
  sideImpulse: number;
  loftVelY: number;
  tileReleaseDelay: number;
  releaseDelay: number;
  swayPhase: number;
  swayAmpX: number;
  swayAmpZ: number;
  tumbleVelX: number;
  tumbleVelY: number;
  tumbleVelZ: number;
}

interface ResignFallingCoordRecord {
  mesh: THREE.Mesh;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  radialDist: number;
  radialNorm: number;
  angle: number;
  waveAxisX: number;
  waveAxisZ: number;
  sideDirX: number;
  sideDirZ: number;
  sideSpeed: number;
  sideImpulse: number;
  releaseDelay: number;
  detached: boolean;
  detachPos: THREE.Vector3;
  detachQuat: THREE.Quaternion;
  popVelY: number;
  swayPhase: number;
  swayAmpX: number;
  swayAmpZ: number;
  tumbleVelX: number;
  tumbleVelY: number;
  tumbleVelZ: number;
}

export interface ResignDecompositionOptions {
  onComplete?: () => void;
  finishY?: number;
  maxDurationSec?: number;
}

export interface AntiEntropyOptions {
  targetFen?: string;
  onComplete?: () => void;
}

interface DisorderedPieceOrigin {
  color: PieceColor;
  type: PieceType;
  x: number;
  z: number;
  wasCaptured: boolean;
  used: boolean;
}

interface AntiEntropyTileRecord {
  tile: BoardSquareTileRecord;
  startPos: THREE.Vector3;
  ctrlPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  startDelay: number;
  duration: number;
  arriveTime: number;
}

interface AntiEntropyCoordRecord {
  mesh: THREE.Mesh;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  startPos: THREE.Vector3;
  ctrlPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  startDelay: number;
  duration: number;
  locked: boolean;
}

interface AntiEntropyFigureRecord {
  group: THREE.Group;
  contactShadow: THREE.Object3D | null;
  restPos: THREE.Vector3;
  restQuat: THREE.Quaternion;
  startPos: THREE.Vector3;
  ctrlPos: THREE.Vector3;
  startQuat: THREE.Quaternion;
  startScale: number;
  startDelay: number;
  duration: number;
  peakArcLift: number;
}

const PIECE_TIP_DIMENSIONS: Record<
  PieceType,
  { baseRadius: number; lipHeight: number; headRadius: number; headHeight: number }
> = {
  p: { baseRadius: 0.312, lipHeight: 0.048, headRadius: 0.168, headHeight: 0.785 },
  r: { baseRadius: 0.352, lipHeight: 0.05, headRadius: 0.256, headHeight: 1.06 },
  n: { baseRadius: 0.358, lipHeight: 0.052, headRadius: 0.245, headHeight: 0.96 },
  b: { baseRadius: 0.348, lipHeight: 0.048, headRadius: 0.2, headHeight: 1.04 },
  q: { baseRadius: 0.378, lipHeight: 0.056, headRadius: 0.258, headHeight: 1.3 },
  k: { baseRadius: 0.398, lipHeight: 0.06, headRadius: 0.28, headHeight: 1.38 },
};

export interface BoardPointerDownResult {
  action: 'moved' | 'drag-start' | 'preselected' | 'none';
  wasAlreadySelected?: boolean;
}

interface SceneCallbacks {
  onSquareClick: (square: string) => boolean | void;
  onBoardPointerDown?: (square: string) => BoardPointerDownResult;
  canDragPieceAtSquare?: (square: string) => boolean;
  onDragMove?: (from: string, to: string) => boolean;
  onTreeSquareClick?: (square: string) => void;
  onUpperRightVoidChange?: (spec: UpperRightVoidSpec) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
  onSecretCoord8DoubleClick?: () => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS = ['1', '2', '3', '4', '5', '6', '7', '8'];
const BOARD_TOP_Y = 0.06;
const TABLE_SURFACE_Y = -0.405;
const TABLE_MESH_CENTER_Y = TABLE_SURFACE_Y - 0.255;

// Dynamic hardware profile split for Android / iOS vs PC
const isMobile =
  typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent);

// Module-scoped reusable vectors to ensure zero GC inside animation frames
const _tmpVec = new THREE.Vector3();
const _rayMouse = new THREE.Vector2();
const _dogPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -BOARD_TOP_Y);
const _dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(BOARD_TOP_Y + 0.34));
const _dragHit = new THREE.Vector3();
const _dogRaycaster = new THREE.Raycaster();
const _dogPos = new THREE.Vector3();
const _dogTan = new THREE.Vector3();
const _dogProj = new THREE.Vector3();
const _dogUp = new THREE.Vector3(0, 1, 0);
const _dogPush = new THREE.Vector3();
const _dogAxis = new THREE.Vector3();
const _dogCamForward = new THREE.Vector3();
const _dogCamRight = new THREE.Vector3();
const _dogLaunchLeft = new THREE.Vector3();
const _dogLaunchDepth = new THREE.Vector3();
const _dogTiltQuat = new THREE.Quaternion();
const _dogSpinQuat = new THREE.Quaternion();
const _hamPosA = new THREE.Vector3();
const _hamTanA = new THREE.Vector3();
const _hamPosB = new THREE.Vector3();
const _hamTanB = new THREE.Vector3();
const _hamPosC = new THREE.Vector3();
const _hamSide = new THREE.Vector3();
// True-to-mesh oriented 3-sphere swept collision hull enclosing MiniHamsterActor at scale 0.92
// (actual visual half-width ≈ 0.272; keeps fur clear of pieces while gliding smoothly through diagonal corridors).
const HAMSTER_HULL_SPHERES: ReadonlyArray<{ zOffset: number; radius: number }> = [
  { zOffset: -0.19, radius: 0.288 },
  { zOffset: 0.05, radius: 0.278 },
  { zOffset: 0.29, radius: 0.238 },
];
const HAMSTER_PIECE_CLEARANCE_PAD = 0.038;
const PIECE_FULL_HEIGHT: Record<PieceType, number> = {
  p: 0.96,
  r: 1.18,
  n: 1.32,
  b: 1.38,
  q: 1.58,
  k: 1.74,
};
const _captureDir = new THREE.Vector3();
const _captureAxis = new THREE.Vector3();
const _captureQuat = new THREE.Quaternion();
const _captureSpinQuat = new THREE.Quaternion();
const _captureUp = new THREE.Vector3(0, 1, 0);
const _resignWaveAxis = new THREE.Vector3();
const _resignPivotOffset = new THREE.Vector3();
const _resignEuler = new THREE.Euler();
const _resignWaveQuat = new THREE.Quaternion();
const _resignTumbleQuat = new THREE.Quaternion();
const _antiQuatA = new THREE.Quaternion();
const _antiQuatB = new THREE.Quaternion();

export function squareToWorld(square: string, target = new THREE.Vector3()): THREE.Vector3 {
  const fileIdx = square.charCodeAt(0) - 97; // 0..7 (a..h)
  const rankIdx = Number(square[1]) - 1; // 0..7 (1..8)
  const x = fileIdx - 3.5;
  const z = 3.5 - rankIdx; // rank 1 at +3.5 (near White), rank 8 at -3.5 (near Black)
  return target.set(x, BOARD_TOP_Y, z);
}

/**
 * Canonical branch ordering shared between the 3D LineSegments draw-range buffer and
 * the Slow-Motion Calculation Slider: orders stably by ply (0 -> 1 -> 2 -> 3+), then
 * by discovery timestamp `atMs` (or original index), excluding zero-length squares.
 */
export function orderSearchTreeEdgesForDisplay(edges: SearchTreeEdge[]): SearchTreeEdge[] {
  const valid: Array<{ e: SearchTreeEdge; idx: number }> = [];
  for (let i = 0; i < edges.length; i++) {
    const e = edges[i];
    if (e.from.length >= 2 && e.to.length >= 2 && e.from !== e.to) {
      const startFile = e.from.charCodeAt(0) - 97;
      const startRank = Number(e.from[1]) - 1;
      const endFile = e.to.charCodeAt(0) - 97;
      const endRank = Number(e.to[1]) - 1;
      if (Math.hypot(endFile - startFile, startRank - endRank) >= 0.2) {
        valid.push({ e, idx: i });
      }
    }
  }
  valid.sort((a, b) => {
    if (a.e.ply !== b.e.ply) return a.e.ply - b.e.ply;
    const tA = a.e.atMs ?? a.idx;
    const tB = b.e.atMs ?? b.idx;
    return tA !== tB ? tA - tB : a.idx - b.idx;
  });
  return valid.map((item) => item.e);
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class ChessScene3D {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private isSoftwareGl: boolean;
  private isMobileDevice: boolean;
  private webglUnavailable = false;

  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private controls!: OrbitControls;
  private envTexture: THREE.Texture | null = null;

  // Lights
  private keyLight!: THREE.DirectionalLight;
  private hemiLight!: THREE.HemisphereLight;
  private rimLight!: THREE.DirectionalLight;

  // Board & materials
  private currentSkinId: BoardSkinId = 'walnut-maple';
  private currentMood: LightingMood = 'warm-studio';
  private boardGroup = new THREE.Group();
  private coordGroup = new THREE.Group();
  private pieceGroup = new THREE.Group();
  private capturedGroup = new THREE.Group();
  private captureSweepGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();
  private arrowGroup = new THREE.Group();
  private treeLineGroup = new THREE.Group();
  private hitboxes: THREE.Mesh[] = [];

  private lightSquareMats: THREE.MeshStandardMaterial[] = [];
  private darkSquareMats: THREE.MeshStandardMaterial[] = [];
  private tileGeometries: THREE.BufferGeometry[] = [];
  private hitboxGeo: THREE.BufferGeometry | null = null;
  private hitboxMat: THREE.Material | null = null;
  private frameMat!: THREE.MeshStandardMaterial;
  private recessBedMat!: THREE.MeshStandardMaterial;
  private tableMat!: THREE.MeshBasicMaterial;
  private tableMesh: THREE.Mesh | null = null;
  private contactPlaneMesh: THREE.Mesh | null = null;
  private mainSlabMesh: THREE.Mesh | null = null;
  private mainSlabRestY = 0.013;
  private recessBedMesh: THREE.Mesh | null = null;
  private frameRimMesh: THREE.Mesh | null = null;
  private frameRimRestY = 0.0554;
  private boardSquareTiles: BoardSquareTileRecord[] = [];
  private boardTileBySquare = new Map<string, BoardSquareTileRecord>();
  private coordMaterials: THREE.MeshStandardMaterial[] = [];
  private resignDecompositionActive = false;
  private resignDecompositionSettled = false;
  private resignDecompositionElapsed = 0;
  private resignFinishY = -18.5;
  private resignMaxDurationSec = Infinity;
  private resignOnComplete: (() => void) | null = null;
  private resignFrameSideX = 0.78;
  private resignFrameSideZ = -0.62;
  private resignFallingFigures: ResignFallingFigureRecord[] = [];
  private resignFallingCoords: ResignFallingCoordRecord[] = [];
  private antiEntropyActive = false;
  private antiEntropyElapsed = 0;
  private antiEntropyOnComplete: (() => void) | null = null;
  private disorderedPieceOriginPool: DisorderedPieceOrigin[] = [];
  private antiEntropyTiles: AntiEntropyTileRecord[] = [];
  private antiEntropyCoords: AntiEntropyCoordRecord[] = [];
  private antiEntropyFigures: AntiEntropyFigureRecord[] = [];
  private antiEntropyFrameStartPos = new THREE.Vector3();
  private antiEntropyFrameCtrlPos = new THREE.Vector3();
  private antiEntropyFrameStartQuat = new THREE.Quaternion();
  private boardEntranceActive = false;
  private boardEntranceElapsed = 0;
  private boardEntranceDuration = 0.62;
  private whitePieceMats!: PieceMaterialSet;
  private blackPieceMats!: PieceMaterialSet;
  private whiteDangerMats!: PieceMaterialSet;
  private whiteAttackerMats!: PieceMaterialSet;
  private blackDangerMats!: PieceMaterialSet;
  private blackAttackerMats!: PieceMaterialSet;
  private pieceContactShadowMat!: THREE.MeshBasicMaterial;
  private enableShadows = true;

  private pieceGeoCache = createPieceGeometryCache();
  private pieceMap = new Map<string, { group: THREE.Group; type: PieceType; color: PieceColor }>();
  private animations: ActivePieceAnim[] = [];
  private captureSweeps: CaptureSweepAnim[] = [];

  // Overlays
  private hoverRing!: THREE.Mesh;
  private selectedRing!: THREE.Mesh;
  private checkRing!: THREE.Mesh;
  private lastFromPlate!: THREE.Mesh;
  private lastToPlate!: THREE.Mesh;
  private legalMarkerGroup = new THREE.Group();
  private speechHighlightGroup = new THREE.Group();
  private activeSpeechHighlights: SpeechPieceHighlight[] = [];
  private highlightedPieceGroups = new Map<THREE.Group, PieceColor>();
  private speechPulseTime = 0;
  private speechHaloRingGeo = new THREE.RingGeometry(0.35, 0.48, 40);
  private speechHaloDiscGeo = new THREE.CircleGeometry(0.45, 36);
  private speechDangerRingMat = new THREE.MeshBasicMaterial({
    color: 0xff453a,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.92,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  private speechDangerDiscMat = new THREE.MeshBasicMaterial({
    color: 0xff3b2f,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private speechAttackerRingMat = new THREE.MeshBasicMaterial({
    color: 0xfbbf24,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.9,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  private speechAttackerDiscMat = new THREE.MeshBasicMaterial({
    color: 0xf59e0b,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  private legalQuietGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.018, 24);
  private legalCaptureGeo = new THREE.RingGeometry(0.32, 0.43, 32);
  private legalQuietMat = new THREE.MeshStandardMaterial({
    color: 0xb5e3ff,
    emissive: 0x7cc8f8,
    emissiveIntensity: 0.42,
    roughness: 0.3,
    transparent: true,
    opacity: 0.88,
  });
  private legalCaptureMat = new THREE.MeshBasicMaterial({
    color: 0xd94f4f,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.88,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });

  // Calculation search-tree preview & arrow fade state
  private calcPreviewTimers: number[] = [];
  private calcPreviewActive = false;
  private calcWaitingForClick = false;
  private calcNextBranchFn: (() => void) | null = null;
  private calcPreviewRestoreState: SceneVisualState | null = null;
  private latestSyncedState: SceneVisualState | null = null;
  private arrowFadeActive = false;
  private arrowFadeElapsed = 0;
  private arrowFadeDuration = 0.85;
  private arrowFadeCompleteCb: (() => void) | null = null;

  // Full search-tree thin-line live-development & 5s hold state (single batched LineSegments)
  private treeSweepPhase: 'idle' | 'developing' | 'holding' | 'fading' = 'idle';
  private treeVisibleEdgesFloat = 0;
  private treeSweepTotalEdges = 0;
  private treeFinalized = false;
  private treeDevelopRateEdgesPerSec = 140;
  private treeHoldDurationSec = 5.0;
  private treeFadeDurationSec = 0.35;
  private treeFadeElapsed = 0;
  private treeHoldTimer = 0;
  private treeSweepMesh: THREE.LineSegments | null = null;
  private treeLastPopulatedEdges: SearchTreeEdge[] | null = null;
  private treeDevelopedCb: (() => void) | null = null;
  private treeSweepCompleteCb: (() => void) | null = null;

  // Special Event: Small White Fluffy Puppy Rampage across the 3D chessboard
  private wildDog: WildDogActor | null = null;
  private wildDogPhase: 'idle' | 'running' | 'hold' | 'recovering' = 'idle';
  private wildDogCurve: THREE.CatmullRomCurve3 | null = null;
  private wildDogElapsed = 0;
  private wildDogDuration = 3.55;
  private wildDogPhaseTimer = 0;
  private wildDogNextBarkAt = 0;
  private wildDogBarkEnv = 0;
  private wildDogLastToppleAudioMs = 0;
  private wildDogTippedPieces = new Map<THREE.Group, TippedPieceAnim>();
  private wildDogSoundMuted = false;
  private wildDogScale = 1.74;
  private wildDogLaunchScale = 2.376;
  private wildDogLaunchLiftY = 2.15;
  private wildDogLaunchYaw = -Math.PI / 2;

  // Special 3D Event: Dark Grey Russian Mini Hamster (black dorsal stripe), White Mini Hamster
  // (pink nose & pink claws) chasing wildly across the board, followed by a tiny 0.75x scared
  // brownish Russian mini hamster streaking dead-straight from edge to edge of the screen
  private hamsterGrey: MiniHamsterActor | null = null;
  private hamsterWhite: MiniHamsterActor | null = null;
  private hamsterBrown: MiniHamsterActor | null = null;
  private hamsterActive = false;
  private hamsterCurve: THREE.CatmullRomCurve3 | null = null;
  private hamsterElapsed = 0;
  private hamsterDuration = 6.2;
  private hamsterNextSqueakAt = 0;
  private hamsterSqueakEnvWhite = 0;
  private hamsterSqueakEnvGrey = 0;
  private hamsterSoundMuted = false;
  private hamsterWobbles = new Map<THREE.Group, WobblePieceAnim>();
  private hamsterWhitePos = new THREE.Vector3();
  private hamsterGreyPos = new THREE.Vector3();
  private hamsterWhiteYaw = 0;
  private hamsterGreyYaw = 0;
  private hamsterWhiteVaultY = 0;
  private hamsterGreyVaultY = 0;
  private hamsterWhiteLaneScale = 1;
  private hamsterGreyLaneScale = 1;
  private hamsterWhiteInit = false;
  private hamsterGreyInit = false;
  private hamsterBrownStart = new THREE.Vector3();
  private hamsterBrownMid = new THREE.Vector3();
  private hamsterBrownEnd = new THREE.Vector3();
  private hamsterBrownYaw = 0;
  private hamsterBrownYawLeg1 = 0;
  private hamsterBrownYawLeg2 = 0;
  private hamsterBrownStartAt = 6.8;
  private hamsterBrownDuration = 1.92;
  private hamsterBrownVaultY = 0;
  private lastPiecesBoardKey: string | null = null;

  // Special 3D Extension: Multicolor neon PCB opening flowchart growing seamlessly out of builtin_opening.mp4
  private openingFlowchart: OpeningFlowchart3D | null = null;
  // Special 3D Extension: Golden-mahogany & glowing emerald Tree of Life unfolding out of angel_case_calc_pure.mp4
  private calcPureTree: CalcPureTree3D | null = null;

  // Camera transition & responsive maximum-extent framing state
  private currentPreset: CameraPreset = 'white';
  private userAdjustedCamera = false;
  private cameraPivotLocked = true;
  private camGoalPos: THREE.Vector3 | null = null;
  private camGoalTarget: THREE.Vector3 | null = null;
  private angelOverlayVisible = true;
  private lastEmittedVoid: UpperRightVoidSpec | null = null;

  // Interaction
  private raycaster = new THREE.Raycaster();
  private coordRaycaster = new THREE.Raycaster();
  private pointerDownPos = { x: 0, y: 0 };
  private dragOriginSquare: string | null = null;
  private activeDragPointerId: number | null = null;
  private dragPieceGroup: THREE.Group | null = null;
  private dragPieceOrigPos = new THREE.Vector3();
  private dragMovedEnough = false;
  private dragWasAlreadySelected = false;
  private pointerConsumedOnDownId: number | null = null;
  private boundPointerCancel!: (e: PointerEvent) => void;
  private boundWindowPointerUp?: (e: PointerEvent) => void;
  private lastCoord8TapMs = 0;
  private hoveredSquare: string | null = null;
  private lastHoverRaycastTime = 0;

  // Render scheduling (on-demand + software GL fence pacing + Power Save Mode FPS cap)
  private frameId = 0;
  private powerSaveTimerId = 0;
  private powerSaveMode = false;
  private lastRenderAtMs = 0;
  private readonly POWER_SAVE_FRAME_INTERVAL_MS = 42; // ~24 FPS active cap in Power Save Mode
  private renderBusy = false;
  private renderScheduledAtMs = 0;
  private renderDirty = false;
  private lastFrameTime = performance.now();
  private disposed = false;

  // Bound event listeners
  private resizeObserver: ResizeObserver | null = null;
  private boundPointerDown!: (e: PointerEvent) => void;
  private boundPointerUp!: (e: PointerEvent) => void;
  private boundPointerMove!: (e: PointerEvent) => void;
  private boundPointerLeave!: () => void;
  private boundDblClick!: (e: MouseEvent) => void;
  private boundContextLost!: (e: Event) => void;
  private boundContextRestored!: () => void;
  private boundSystemWake?: () => void;

  constructor(
    container: HTMLElement,
    initialSkin: BoardSkinId,
    initialMood: LightingMood,
    callbacks: SceneCallbacks,
  ) {
    this.container = container;
    this.callbacks = callbacks;
    this.currentSkinId = initialSkin;
    this.currentMood = initialMood;
    this.isSoftwareGl = detectSoftwareGl();
    this.isMobileDevice = isMobile;
    this.enableShadows = !this.isSoftwareGl && !this.isMobileDevice;

    const width = Math.max(container.clientWidth || window.innerWidth, 1);
    const height = Math.max(container.clientHeight || window.innerHeight, 1);

    // 1. Safely initialize WebGLRenderer inside try/catch with fallback context options
    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: !this.isSoftwareGl && !this.isMobileDevice,
        powerPreference: this.isMobileDevice ? 'default' : 'high-performance',
      });
    } catch {
      try {
        this.renderer = new THREE.WebGLRenderer({ antialias: false });
      } catch {
        this.webglUnavailable = true;
        this.callbacks.onContextLost?.();
        return;
      }
    }

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = LIGHTING_MOODS[initialMood].exposure;

    // Device pixel ratio split: 1.0 on software GL, max 1.5 on mobile, max 2.0 on PC
    const dpr = this.isSoftwareGl
      ? 1
      : this.isMobileDevice
        ? Math.min(window.devicePixelRatio || 1, 1.5)
        : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.shadowMap.enabled = this.enableShadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.backgroundColor = '#000000';
    container.appendChild(this.renderer.domElement);

    // 2. Scene & Studio Environment (Pure #000000 Pitch-Black Background)
    this.scene = new THREE.Scene();
    const skin = BOARD_SKINS[initialSkin];
    this.scene.background = new THREE.Color(0x000000);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    // 3. Camera & OrbitControls (fitted to maximum unobstructed screen extent on start)
    this.camera = new THREE.PerspectiveCamera(30, width / height, 0.1, 160);
    const initialPose = this.frameCameraPoseForViewport('white', width, height);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = false;
    this.controls.enableRotate = !this.cameraPivotLocked;
    this.controls.enableZoom = !this.cameraPivotLocked;
    this.controls.enabled = !this.cameraPivotLocked;
    this.controls.minDistance = 5.5;
    this.controls.maxDistance = 46.0;
    this.controls.minPolarAngle = 0.12;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.1;

    this.camera.position.copy(initialPose.pos);
    this.controls.target.copy(initialPose.target);
    this.controls.update();
    this.emitUpperRightVoid(width, height, initialPose.pos, initialPose.target);

    this.controls.addEventListener('start', () => {
      this.userAdjustedCamera = true;
      this.camGoalPos = null;
      this.camGoalTarget = null;
    });
    this.controls.addEventListener('change', () => {
      this.requestRender();
    });
    this.controls.addEventListener('end', () => {
      const cw = Math.max(this.container.clientWidth || window.innerWidth, 1);
      const ch = Math.max(this.container.clientHeight || window.innerHeight, 1);
      this.emitUpperRightVoid(cw, ch, this.camera.position, this.controls.target);
    });

    // 4. Crisp architectural studio lighting for sharply defined cast piece silhouettes
    const mood = LIGHTING_MOODS[initialMood];
    this.keyLight = new THREE.DirectionalLight(mood.keyColor, mood.keyIntensity);
    this.keyLight.position.set(8.4, 7.4, 5.4);
    this.keyLight.target.position.set(0, 0, 0);
    this.keyLight.castShadow = this.enableShadows;
    const shadowMapDim = this.isSoftwareGl ? 1024 : this.isMobileDevice ? 2048 : 4096;
    this.keyLight.shadow.mapSize.set(shadowMapDim, shadowMapDim);
    this.keyLight.shadow.camera.near = 4.6;
    this.keyLight.shadow.camera.far = 19.6;
    this.keyLight.shadow.camera.left = -6.5;
    this.keyLight.shadow.camera.right = 6.5;
    this.keyLight.shadow.camera.top = 5.6;
    this.keyLight.shadow.camera.bottom = -4.3;
    this.keyLight.shadow.bias = -0.00008;
    this.keyLight.shadow.normalBias = 0.002;
    this.keyLight.shadow.radius = 0;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.hemiLight = new THREE.HemisphereLight(mood.hemiSky, mood.hemiGround, mood.hemiIntensity);
    this.scene.add(this.hemiLight);

    // Subtle rim light separates dark piece silhouettes cleanly without washing out cast shadows
    this.rimLight = new THREE.DirectionalLight(mood.rimColor, mood.rimIntensity);
    this.rimLight.position.set(-8.5, 2.2, -8.5);
    this.scene.add(this.rimLight);

    // 5. Build materials, board architecture, overlays, and raycast hitboxes
    this.initMaterials(skin);
    this.buildTableAndBoard();
    this.buildOverlays();
    this.wildDog = new WildDogActor(this.enableShadows);
    this.hamsterGrey = new MiniHamsterActor('russian-grey', this.enableShadows);
    this.hamsterWhite = new MiniHamsterActor('snow-white', this.enableShadows);
    this.hamsterBrown = new MiniHamsterActor('russian-brown', this.enableShadows);
    this.openingFlowchart = new OpeningFlowchart3D();
    this.calcPureTree = new CalcPureTree3D();
    this.scene.add(
      this.boardGroup,
      this.coordGroup,
      this.overlayGroup,
      this.pieceGroup,
      this.capturedGroup,
      this.captureSweepGroup,
      this.treeLineGroup,
      this.arrowGroup,
      this.wildDog.root,
      this.wildDog.dustGroup,
      this.hamsterGrey.root,
      this.hamsterGrey.dustGroup,
      this.hamsterWhite.root,
      this.hamsterWhite.dustGroup,
      this.hamsterBrown.root,
      this.hamsterBrown.dustGroup,
      this.openingFlowchart.root,
      this.calcPureTree.root,
    );
    this.rebuildCoordinates(skin.coordTextColor, skin.frameGrainHex, skin.boardEnvIntensity);

    this.raycaster.layers.set(1);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // 6. Listeners (capture-phase pointer listeners intercept piece touches BEFORE OrbitControls!)
    this.boundPointerDown = (e) => this.handlePointerDown(e);
    this.boundPointerUp = (e) => this.handlePointerUp(e);
    this.boundPointerMove = (e) => this.handlePointerMove(e);
    this.boundPointerCancel = (e) => this.handlePointerCancel(e);
    this.boundPointerLeave = () => {
      if (this.hoveredSquare && !this.dragOriginSquare) {
        this.hoveredSquare = null;
        this.hoverRing.visible = false;
        this.renderer.domElement.style.cursor = this.cameraPivotLocked ? 'default' : 'grab';
        this.requestRender();
      }
    };
    this.boundDblClick = (e) => this.handleDblClick(e);
    this.boundContextLost = (e) => {
      e.preventDefault();
      cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.frameId);
      window.clearTimeout(this.powerSaveTimerId);
      this.powerSaveTimerId = 0;
      this.renderBusy = false;
      this.callbacks.onContextLost?.();
    };
    this.boundContextRestored = () => {
      this.callbacks.onContextRestored?.();
      this.requestRender();
    };

    const dom = this.renderer.domElement;
    dom.style.cursor = this.cameraPivotLocked ? 'default' : 'grab';
    dom.addEventListener('pointerdown', this.boundPointerDown, { capture: true });
    dom.addEventListener('pointerup', this.boundPointerUp, { capture: true });
    dom.addEventListener('pointermove', this.boundPointerMove, { capture: true });
    dom.addEventListener('pointercancel', this.boundPointerCancel, { capture: true });
    dom.addEventListener('pointerleave', this.boundPointerLeave);
    if (this.callbacks.onSecretCoord8DoubleClick) {
      dom.addEventListener('dblclick', this.boundDblClick);
    }
    dom.addEventListener('webglcontextlost', this.boundContextLost);
    dom.addEventListener('webglcontextrestored', this.boundContextRestored);

    this.boundWindowPointerUp = (e: PointerEvent) => {
      if (this.pointerConsumedOnDownId === e.pointerId) {
        this.pointerConsumedOnDownId = null;
      }
      if (this.activeDragPointerId !== null && e.pointerId === this.activeDragPointerId) {
        this.cancelActiveDrag(true);
      }
    };
    window.addEventListener('pointerup', this.boundWindowPointerUp);
    window.addEventListener('pointercancel', this.boundWindowPointerUp);

    this.boundSystemWake = () => {
      if (this.disposed || this.webglUnavailable) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (this.renderBusy && performance.now() - this.renderScheduledAtMs > 800) {
        cancelAnimationFrame(this.frameId);
        window.clearTimeout(this.frameId);
        window.clearTimeout(this.powerSaveTimerId);
        this.powerSaveTimerId = 0;
        this.renderBusy = false;
      }
      this.lastFrameTime = performance.now();
      this.handleResize();
      this.requestRender();
    };
    window.addEventListener('focus', this.boundSystemWake);
    window.addEventListener('pageshow', this.boundSystemWake);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.boundSystemWake);
    }

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.requestRender();
  }

  private buildSkinTextures(skin: (typeof BOARD_SKINS)[BoardSkinId]) {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    const veneerStyles: WoodFigureStyle[] = [
      'cathedral',
      'quartersawn',
      'ribbon',
      'curly',
      'burl',
    ];

    // Natural beige sycamore/maple plank cuts: subtle per-plank beige hue & figure contrast so every light checker reads as its own distinct piece of wood
    const lightPlankSpecs: ReadonlyArray<{
      seed: number;
      baseHex: string;
      grainHex: string;
      contrast: number;
      rotateQuarter: boolean;
    }> = [
      { seed: 11, baseHex: '#b6a07f', grainHex: '#806848', contrast: 0.96, rotateQuarter: false },
      { seed: 23, baseHex: '#b09a79', grainHex: '#7a6242', contrast: 1.12, rotateQuarter: false },
      { seed: 37, baseHex: '#aa9372', grainHex: '#755d3d', contrast: 1.04, rotateQuarter: true },
      { seed: 53, baseHex: '#b9a484', grainHex: '#846c4c', contrast: 0.88, rotateQuarter: false },
      { seed: 71, baseHex: '#ad9675', grainHex: '#775f3f', contrast: 1.18, rotateQuarter: false },
      { seed: 89, baseHex: '#a7906f', grainHex: '#72593a', contrast: 1.06, rotateQuarter: true },
      { seed: 107, baseHex: '#b49f80', grainHex: '#7e6747', contrast: 0.94, rotateQuarter: false },
      { seed: 127, baseHex: '#af9877', grainHex: '#796141', contrast: 1.16, rotateQuarter: false },
      { seed: 149, baseHex: '#b59f7e', grainHex: '#7f6646', contrast: 1.02, rotateQuarter: true },
      { seed: 167, baseHex: '#a99271', grainHex: '#745b3c', contrast: 1.22, rotateQuarter: false },
      { seed: 191, baseHex: '#b29c7c', grainHex: '#7d6545', contrast: 0.9, rotateQuarter: false },
      { seed: 211, baseHex: '#ac9574', grainHex: '#775e3f', contrast: 1.1, rotateQuarter: true },
    ];

    const lightVariants = lightPlankSpecs.map((plank, idx) =>
      createProceduralPbrMaps(
        skin.id === 'walnut-maple' ? plank.baseHex : skin.lightSquare.baseHex,
        skin.id === 'walnut-maple' ? plank.grainHex : skin.lightSquare.grainHex,
        skin.lightSquare.pattern,
        plank.seed,
        maxAniso,
        {
          size: 512,
          tileSeam: false,
          rotateQuarter: plank.rotateQuarter,
          grainContrast: plank.contrast,
          figureStyle: veneerStyles[idx % veneerStyles.length],
        },
      ),
    );

    const darkPlankSpecs: ReadonlyArray<{
      seed: number;
      baseHex: string;
      grainHex: string;
      contrast: number;
      rotateQuarter: boolean;
    }> = [
      { seed: 17, baseHex: '#351d0f', grainHex: '#1e0e06', contrast: 0.96, rotateQuarter: false },
      { seed: 29, baseHex: '#301a0d', grainHex: '#1b0d05', contrast: 1.06, rotateQuarter: false },
      { seed: 43, baseHex: '#2c170b', grainHex: '#180b04', contrast: 0.92, rotateQuarter: true },
      { seed: 61, baseHex: '#371f10', grainHex: '#201007', contrast: 1.08, rotateQuarter: false },
      { seed: 79, baseHex: '#311a0d', grainHex: '#1b0d05', contrast: 0.98, rotateQuarter: false },
      { seed: 97, baseHex: '#2b160b', grainHex: '#170a04', contrast: 1.04, rotateQuarter: true },
      { seed: 113, baseHex: '#341c0e', grainHex: '#1d0e06', contrast: 0.9, rotateQuarter: false },
      { seed: 137, baseHex: '#2e180c', grainHex: '#190c05', contrast: 1.1, rotateQuarter: false },
      { seed: 157, baseHex: '#361e10', grainHex: '#1f0f06', contrast: 0.95, rotateQuarter: true },
      { seed: 179, baseHex: '#2d180c', grainHex: '#180b04', contrast: 1.05, rotateQuarter: false },
      { seed: 197, baseHex: '#321b0e', grainHex: '#1c0d05', contrast: 0.93, rotateQuarter: false },
      { seed: 223, baseHex: '#2f190c', grainHex: '#1a0c05', contrast: 1.12, rotateQuarter: true },
    ];

    const darkVariants = darkPlankSpecs.map((plank, idx) =>
      createProceduralPbrMaps(
        skin.id === 'walnut-maple' ? plank.baseHex : skin.darkSquare.baseHex,
        skin.id === 'walnut-maple' ? plank.grainHex : skin.darkSquare.grainHex,
        skin.darkSquare.pattern,
        plank.seed,
        maxAniso,
        {
          size: 512,
          tileSeam: false,
          rotateQuarter: plank.rotateQuarter,
          grainContrast: plank.contrast,
          figureStyle: veneerStyles[idx % veneerStyles.length],
        },
      ),
    );

    // Board frame milled from the exact same rich walnut hardwood palette (continuous frame grain, dedicated 6x6 repeat)
    const frameBaseMaps = createProceduralPbrMaps(
      skin.frameBaseHex,
      skin.frameGrainHex,
      skin.framePattern,
      151,
      maxAniso,
      { size: 512, tileSeam: false, grainContrast: 0.88, figureStyle: 'frame' },
    );
    frameBaseMaps.map.repeat.set(6, 6);
    frameBaseMaps.bumpMap.repeat.set(6, 6);
    frameBaseMaps.roughnessMap.repeat.set(6, 6);
    const framePbr = frameBaseMaps;

    const whitePieceHex = `#${skin.whitePiece.color.toString(16).padStart(6, '0')}`;
    const blackPieceHex = `#${skin.blackPiece.color.toString(16).padStart(6, '0')}`;

    const whitePiecePbr = createProceduralPbrMaps(
      whitePieceHex,
      '#756e65',
      'wood',
      101,
      maxAniso,
      { size: 512, tileSeam: false, rotateQuarter: true, grainContrast: 1.35, smoothTurned: true },
    );
    const blackPiecePbr = createProceduralPbrMaps(
      blackPieceHex,
      '#0d0704',
      'wood',
      131,
      maxAniso,
      { size: 512, tileSeam: false, rotateQuarter: true, grainContrast: 0.65, smoothTurned: true },
    );

    return { lightVariants, darkVariants, framePbr, whitePiecePbr, blackPiecePbr };
  }

  private initMaterials(skin: (typeof BOARD_SKINS)[BoardSkinId]): void {
    const { lightVariants, darkVariants, framePbr, whitePiecePbr, blackPiecePbr } =
      this.buildSkinTextures(skin);

    const pieceAoTex = createContactShadowTexture();

    this.pieceContactShadowMat = new THREE.MeshBasicMaterial({
      map: pieceAoTex,
      transparent: true,
      depthWrite: false,
      opacity: this.enableShadows ? 0.36 : 0.54,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    const bumpAmount = 0.014;

    // Mobile fallback: MeshStandardMaterial on Android/iOS; MeshPhysicalMaterial on PC (vertexColors carries subtle per-checker wood variation)
    const boardSurfaceTint = 0xf0ebe3;
    this.lightSquareMats = lightVariants.map((v) =>
      this.isMobileDevice
        ? new THREE.MeshStandardMaterial({
            color: boardSurfaceTint,
            vertexColors: true,
            map: v.map,
            bumpMap: v.bumpMap,
            bumpScale: bumpAmount,
            roughnessMap: v.roughnessMap,
            roughness: skin.lightSquare.roughness,
            metalness: skin.lightSquare.metalness,
            envMapIntensity: skin.boardEnvIntensity,
          })
        : new THREE.MeshPhysicalMaterial({
            color: boardSurfaceTint,
            vertexColors: true,
            map: v.map,
            bumpMap: v.bumpMap,
            bumpScale: bumpAmount,
            roughnessMap: v.roughnessMap,
            roughness: skin.lightSquare.roughness,
            metalness: skin.lightSquare.metalness,
            clearcoat: skin.lightSquare.clearcoat,
            clearcoatRoughness: 0.46,
            envMapIntensity: skin.boardEnvIntensity,
          }),
    );

    this.darkSquareMats = darkVariants.map((v) =>
      this.isMobileDevice
        ? new THREE.MeshStandardMaterial({
            color: boardSurfaceTint,
            vertexColors: true,
            map: v.map,
            bumpMap: v.bumpMap,
            bumpScale: bumpAmount,
            roughnessMap: v.roughnessMap,
            roughness: skin.darkSquare.roughness,
            metalness: skin.darkSquare.metalness,
            envMapIntensity: skin.boardEnvIntensity,
          })
        : new THREE.MeshPhysicalMaterial({
            color: boardSurfaceTint,
            vertexColors: true,
            map: v.map,
            bumpMap: v.bumpMap,
            bumpScale: bumpAmount,
            roughnessMap: v.roughnessMap,
            roughness: skin.darkSquare.roughness,
            metalness: skin.darkSquare.metalness,
            clearcoat: skin.darkSquare.clearcoat,
            clearcoatRoughness: 0.46,
            envMapIntensity: skin.boardEnvIntensity,
          }),
    );

    this.frameMat = this.isMobileDevice
      ? new THREE.MeshStandardMaterial({
          color: boardSurfaceTint,
          map: framePbr.map,
          bumpMap: framePbr.bumpMap,
          bumpScale: bumpAmount,
          roughnessMap: framePbr.roughnessMap,
          roughness: skin.darkSquare.roughness,
          metalness: skin.darkSquare.metalness,
          envMapIntensity: skin.boardEnvIntensity,
        })
      : new THREE.MeshPhysicalMaterial({
          color: boardSurfaceTint,
          map: framePbr.map,
          bumpMap: framePbr.bumpMap,
          bumpScale: bumpAmount,
          roughnessMap: framePbr.roughnessMap,
          roughness: skin.darkSquare.roughness,
          metalness: skin.darkSquare.metalness,
          clearcoat: skin.darkSquare.clearcoat,
          clearcoatRoughness: 0.46,
          envMapIntensity: skin.boardEnvIntensity,
        });

    this.recessBedMat = new THREE.MeshStandardMaterial({
      color: 0x0c0502,
      roughness: 0.96,
      metalness: 0.0,
      envMapIntensity: 0.015,
    });

    this.tableMat = new THREE.MeshBasicMaterial({
      color: 0x000000,
      toneMapped: false,
    });

    const whiteGrooveColor = new THREE.Color(skin.whitePiece.collarColor).multiplyScalar(0.5);
    const blackGrooveColor = new THREE.Color(skin.blackPiece.collarColor).multiplyScalar(0.55);
    const whitePieceSpec = 0.16;
    const whiteEnvIntensity = skin.pieceEnvIntensity * 0.42;

    this.whitePieceMats = {
      body: this.isMobileDevice
        ? new THREE.MeshStandardMaterial({
            color: 0xffffff,
            vertexColors: true,
            map: whitePiecePbr.map,
            bumpMap: whitePiecePbr.bumpMap,
            bumpScale: 0.0032,
            roughnessMap: whitePiecePbr.roughnessMap,
            roughness: skin.whitePiece.roughness,
            metalness: skin.whitePiece.metalness,
            envMapIntensity: whiteEnvIntensity,
          })
        : new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            vertexColors: true,
            map: whitePiecePbr.map,
            bumpMap: whitePiecePbr.bumpMap,
            bumpScale: 0.0032,
            roughnessMap: whitePiecePbr.roughnessMap,
            roughness: skin.whitePiece.roughness,
            metalness: skin.whitePiece.metalness,
            clearcoat: skin.whitePiece.clearcoat,
            clearcoatRoughness: 0.45,
            specularIntensity: whitePieceSpec,
            envMapIntensity: whiteEnvIntensity,
          }),
      collar: this.isMobileDevice
        ? new THREE.MeshStandardMaterial({
            color: skin.whitePiece.collarColor,
            vertexColors: true,
            bumpMap: whitePiecePbr.bumpMap,
            bumpScale: 0.0022,
            roughness: skin.whitePiece.collarRoughness,
            metalness: skin.whitePiece.collarMetalness,
            envMapIntensity: whiteEnvIntensity,
          })
        : new THREE.MeshPhysicalMaterial({
            color: skin.whitePiece.collarColor,
            vertexColors: true,
            bumpMap: whitePiecePbr.bumpMap,
            bumpScale: 0.0022,
            roughness: skin.whitePiece.collarRoughness,
            metalness: skin.whitePiece.collarMetalness,
            clearcoat: skin.whitePiece.clearcoat,
            clearcoatRoughness: 0.48,
            specularIntensity: whitePieceSpec,
            envMapIntensity: whiteEnvIntensity,
          }),
      groove: new THREE.MeshStandardMaterial({
        color: whiteGrooveColor,
        roughness: 0.65,
        metalness: 0.0,
        envMapIntensity: 0.04,
      }),
      contactShadow: this.pieceContactShadowMat,
    };

    const blackPieceSpec = 0.16;
    const blackEnvIntensity = skin.pieceEnvIntensity * 0.35;
    this.blackPieceMats = {
      body: this.isMobileDevice
        ? new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: blackPiecePbr.map,
            bumpMap: blackPiecePbr.bumpMap,
            bumpScale: 0.0015,
            roughness: skin.blackPiece.roughness,
            metalness: skin.blackPiece.metalness,
            envMapIntensity: blackEnvIntensity,
          })
        : new THREE.MeshPhysicalMaterial({
            color: 0xffffff,
            map: blackPiecePbr.map,
            bumpMap: blackPiecePbr.bumpMap,
            bumpScale: 0.0015,
            roughness: skin.blackPiece.roughness,
            metalness: skin.blackPiece.metalness,
            clearcoat: skin.blackPiece.clearcoat,
            clearcoatRoughness: 0.65,
            specularIntensity: blackPieceSpec,
            envMapIntensity: blackEnvIntensity,
          }),
      collar: this.isMobileDevice
        ? new THREE.MeshStandardMaterial({
            color: skin.blackPiece.collarColor,
            bumpMap: blackPiecePbr.bumpMap,
            bumpScale: 0.0015,
            roughness: skin.blackPiece.collarRoughness,
            metalness: skin.blackPiece.collarMetalness,
            envMapIntensity: blackEnvIntensity * 0.9,
          })
        : new THREE.MeshPhysicalMaterial({
            color: skin.blackPiece.collarColor,
            bumpMap: blackPiecePbr.bumpMap,
            bumpScale: 0.0015,
            roughness: skin.blackPiece.collarRoughness,
            metalness: skin.blackPiece.collarMetalness,
            clearcoat: skin.blackPiece.clearcoat,
            clearcoatRoughness: 0.68,
            specularIntensity: blackPieceSpec,
            envMapIntensity: blackEnvIntensity * 0.9,
          }),
      groove: new THREE.MeshStandardMaterial({
        color: blackGrooveColor,
        roughness: 0.96,
        metalness: 0.0,
        envMapIntensity: 0.015,
      }),
      contactShadow: this.pieceContactShadowMat,
    };

    const clonePieceMatsWithEmissive = (
      src: PieceMaterialSet,
      emissiveHex: number,
      intensity: number,
    ): PieceMaterialSet => {
      const body = src.body.clone() as THREE.MeshStandardMaterial;
      body.emissive = new THREE.Color(emissiveHex);
      body.emissiveIntensity = intensity;
      const collar = src.collar.clone() as THREE.MeshStandardMaterial;
      collar.emissive = new THREE.Color(emissiveHex);
      collar.emissiveIntensity = intensity * 0.9;
      const groove = src.groove.clone();
      groove.emissive = new THREE.Color(emissiveHex);
      groove.emissiveIntensity = intensity * 0.65;
      return {
        body,
        collar,
        groove,
        contactShadow: src.contactShadow,
      };
    };

    // Reuses shared procedural wood textures (zero extra CanvasTextures) with subtle emissive tint
    this.whiteDangerMats = clonePieceMatsWithEmissive(this.whitePieceMats, 0xd95b4f, 0.15);
    this.whiteAttackerMats = clonePieceMatsWithEmissive(this.whitePieceMats, 0xd9a84e, 0.12);
    this.blackDangerMats = clonePieceMatsWithEmissive(this.blackPieceMats, 0xd95b4f, 0.2);
    this.blackAttackerMats = clonePieceMatsWithEmissive(this.blackPieceMats, 0xd9a84e, 0.16);
  }

  private buildTableAndBoard(): void {
    const tableGeo = new THREE.CylinderGeometry(28, 28, 0.5, 64);
    this.tileGeometries.push(tableGeo);
    const table = new THREE.Mesh(tableGeo, this.tableMat);
    table.position.y = TABLE_MESH_CENTER_Y;
    table.receiveShadow = false;
    this.tableMesh = table;
    this.boardGroup.add(table);

    const shadowTex = createContactShadowTexture();
    const contactGeo = new THREE.PlaneGeometry(11.8, 11.8);
    this.tileGeometries.push(contactGeo);
    const contactPlane = new THREE.Mesh(
      contactGeo,
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.9,
      }),
    );
    contactPlane.rotation.x = -Math.PI / 2;
    contactPlane.position.y = TABLE_SURFACE_Y;
    this.contactPlaneMesh = contactPlane;
    this.boardGroup.add(contactPlane);

    const tileHash = (f: number, r: number, salt: number): number => {
      const n = Math.sin((f + 1) * 127.1 + (r + 1) * 311.7 + salt * 74.7) * 43758.5453;
      return n - Math.floor(n);
    };

    const makeRoundedBoardOutline = (half: number, cornerR: number): THREE.Shape => {
      const shape = new THREE.Shape();
      shape.moveTo(-half + cornerR, -half);
      shape.lineTo(half - cornerR, -half);
      shape.quadraticCurveTo(half, -half, half, -half + cornerR);
      shape.lineTo(half, half - cornerR);
      shape.quadraticCurveTo(half, half, half - cornerR, half);
      shape.lineTo(-half + cornerR, half);
      shape.quadraticCurveTo(-half, half, -half, half - cornerR);
      shape.lineTo(-half, -half + cornerR);
      shape.quadraticCurveTo(-half, -half, -half + cornerR, -half);
      return shape;
    };

    const applyPlanarFrameUvs = (geo: THREE.BufferGeometry) => {
      const posAttr = geo.getAttribute('position') as THREE.BufferAttribute;
      const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < posAttr.count; i++) {
        const vx = posAttr.getX(i);
        const vy = posAttr.getY(i);
        const vz = posAttr.getZ(i);
        uvAttr.setXY(i, (vx + vy * 0.85) / 9.2 + 0.5, (vz + vy * 0.72) / 9.2 + 0.5);
      }
      uvAttr.needsUpdate = true;
    };

    const half = 4.46;
    const cornerR = 0.085;
    const slabShape = makeRoundedBoardOutline(half, cornerR);
    // Hollow inner aperture (completely covered by the 8.1×8.1 recessBed during normal play)
    // aligned flush with the 8×8 frame inner wall so decomposing squares reveal a deep, solid 3D frame border.
    const slabInnerHole = new THREE.Path();
    const slabHoleHalf = 4.08;
    slabInnerHole.moveTo(-slabHoleHalf, -slabHoleHalf);
    slabInnerHole.lineTo(-slabHoleHalf, slabHoleHalf);
    slabInnerHole.lineTo(slabHoleHalf, slabHoleHalf);
    slabInnerHole.lineTo(slabHoleHalf, -slabHoleHalf);
    slabInnerHole.closePath();
    slabShape.holes.push(slabInnerHole);

    // 1. Thick architectural walnut outer chassis
    const slabGeo = new THREE.ExtrudeGeometry(slabShape, {
      depth: 0.386,
      bevelEnabled: true,
      bevelThickness: 0.032,
      bevelSize: 0.036,
      bevelSegments: 3,
    });
    slabGeo.rotateX(Math.PI / 2);
    applyPlanarFrameUvs(slabGeo);
    slabGeo.computeVertexNormals();
    this.tileGeometries.push(slabGeo);

    const mainSlab = new THREE.Mesh(slabGeo, this.frameMat);
    mainSlab.position.y = 0.013; // Top shoulder at y = 0.045, bottom at y = -0.405
    mainSlab.userData.isBoardSlab = true;
    mainSlab.castShadow = this.enableShadows;
    mainSlab.receiveShadow = this.enableShadows;
    this.mainSlabMesh = mainSlab;
    this.mainSlabRestY = mainSlab.position.y;
    this.boardGroup.add(mainSlab);

    // 2. Dark hand-glued marquetry sub-veneer bed revealed inside the tiny irregular seams
    const recessBedGeo = new THREE.PlaneGeometry(8.1, 8.1);
    this.tileGeometries.push(recessBedGeo);
    const recessBed = new THREE.Mesh(recessBedGeo, this.recessBedMat);
    recessBed.rotation.x = -Math.PI / 2;
    recessBed.position.y = 0.0475;
    recessBed.userData.isBoardTile = true;
    recessBed.receiveShadow = this.enableShadows;
    this.recessBedMesh = recessBed;
    this.boardGroup.add(recessBed);

    // 3. Flush outer walnut frame border with a very tiny, organically irregular inner gap around the 8x8 checkers
    const frameRimShape = makeRoundedBoardOutline(half, cornerR);
    const innerHole = new THREE.Path();
    const edgeSamples = 32;
    // Note: ExtrudeGeometry bevels expand into holes by bevelSize (0.0032), so base 4.0175 yields a visible lip at ~4.0143
    // against outer checker edges around ~3.9935, leaving a delicate, irregular ~0.014..0.029 marquetry perimeter gap.
    const innerIrregularOffset = (sideIdx: number, t: number): number => {
      const waveA = Math.sin(t * Math.PI * 5 + sideIdx * 1.9) * 0.0028;
      const waveB = Math.cos(t * Math.PI * 13 + sideIdx * 3.1) * 0.0019;
      const stepIdx = Math.floor(t * 16);
      const localNudge = (tileHash(sideIdx * 3 + stepIdx, stepIdx, 61) - 0.5) * 0.0036;
      // Taper subtle corner easing near t=0 and t=1 so the 4 inner corners join smoothly
      const env = Math.sin(t * Math.PI);
      return 4.0175 + (waveA + waveB + localNudge) * (0.35 + 0.65 * env);
    };

    // Clockwise hole path in 2D shape coordinates: (-X,-Z) -> (-X,+Z) -> (+X,+Z) -> (+X,-Z)
    for (let s = 0; s < edgeSamples; s++) {
      const t = s / edgeSamples;
      const zCoord = -4.0175 + t * 8.035;
      const xCoord = -innerIrregularOffset(0, t);
      if (s === 0) innerHole.moveTo(xCoord, zCoord);
      else innerHole.lineTo(xCoord, zCoord);
    }
    for (let s = 0; s < edgeSamples; s++) {
      const t = s / edgeSamples;
      const xCoord = -4.0175 + t * 8.035;
      const zCoord = innerIrregularOffset(1, t);
      innerHole.lineTo(xCoord, zCoord);
    }
    for (let s = 0; s < edgeSamples; s++) {
      const t = s / edgeSamples;
      const zCoord = 4.0175 - t * 8.035;
      const xCoord = innerIrregularOffset(2, t);
      innerHole.lineTo(xCoord, zCoord);
    }
    for (let s = 0; s < edgeSamples; s++) {
      const t = s / edgeSamples;
      const xCoord = 4.0175 - t * 8.035;
      const zCoord = -innerIrregularOffset(3, t);
      innerHole.lineTo(xCoord, zCoord);
    }
    innerHole.closePath();
    frameRimShape.holes.push(innerHole);

    const frameRimBevelSize = 0.0032;
    const frameRimBevelThickness = 0.005;
    const frameRimGeo = new THREE.ExtrudeGeometry(frameRimShape, {
      depth: 0.45,
      curveSegments: 4,
      steps: 1,
      bevelEnabled: true,
      bevelThickness: frameRimBevelThickness,
      bevelSize: frameRimBevelSize,
      bevelSegments: 2,
    });
    frameRimGeo.rotateX(Math.PI / 2);
    applyPlanarFrameUvs(frameRimGeo);
    frameRimGeo.computeVertexNormals();
    this.tileGeometries.push(frameRimGeo);

    const frameRim = new THREE.Mesh(frameRimGeo, this.frameMat);
    frameRim.position.y = 0.0604 - frameRimBevelThickness; // Flush top at y = 0.0604, full 0.46-unit 3D inner wall down to y = -0.3996
    frameRim.userData.isBoardSlab = true;
    frameRim.castShadow = this.enableShadows;
    frameRim.receiveShadow = this.enableShadows;
    this.frameRimMesh = frameRim;
    this.frameRimRestY = frameRim.position.y;
    this.boardGroup.add(frameRim);

    this.boardSquareTiles = [];
    this.boardTileBySquare.clear();

    const hitboxGeo = new THREE.PlaneGeometry(1.0, 1.0);
    const hitboxMat = new THREE.MeshBasicMaterial({ visible: false });
    this.hitboxGeo = hitboxGeo;
    this.hitboxMat = hitboxMat;

    const placedVariant: number[][] = Array.from({ length: 8 }, () => Array<number>(8).fill(-1));
    const sameColorNeighborOffsets: ReadonlyArray<[number, number]> = [
      [-1, -1],
      [1, -1],
      [-2, 0],
      [0, -2],
      [-2, -2],
      [2, -2],
    ];

    const tileBevelSize = 0.0024;
    const tileBevelThickness = 0.0045;
    const tileDepth = 0.285; // Substantial ~0.294-unit thick 3D marquetry blocks revealed during wavy entropy decomposition

    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const square = `${FILES[file]}${RANKS[rank]}`;
        const isLight = (file + rank) % 2 === 1;
        const x = file - 3.5;
        const z = 3.5 - rank;

        const h1 = tileHash(file, rank, 3);
        const h2 = tileHash(file, rank, 11);
        const h3 = tileHash(file, rank, 23);
        const h4 = tileHash(file, rank, 37);
        const h5 = tileHash(file, rank, 53);
        const h6 = tileHash(file, rank, 71);
        const h7 = tileHash(file, rank, 89);
        const h8 = tileHash(file, rank, 103);
        const h9 = tileHash(file, rank, 119);
        const h10 = tileHash(file, rank, 137);

        const variantList = isLight ? this.lightSquareMats : this.darkSquareMats;
        const totalVariants = variantList.length;
        const baseIdx =
          (file * 5 + rank * 7 + Math.floor(h1 * totalVariants)) % totalVariants;
        let variantIdx = baseIdx;
        for (let step = 0; step < totalVariants; step++) {
          const cand = (baseIdx + step * 5) % totalVariants;
          let collides = false;
          for (const [df, dr] of sameColorNeighborOffsets) {
            const nf = file + df;
            const nr = rank + dr;
            if (nf >= 0 && nf < 8 && nr >= 0 && nr < 8 && placedVariant[nr][nf] === cand) {
              collides = true;
              break;
            }
          }
          if (!collides) {
            variantIdx = cand;
            break;
          }
        }
        placedVariant[rank][file] = variantIdx;

        // 4. Hand-cut imperfect marquetry checker geometry:
        // Each corner & edge midpoint is inset from the 0.500 cell boundary by a tiny organic margin (0.0038..0.0092),
        // producing subtly hand-planed edges and very, very tiny irregular gaps (~0.008..0.018) between neighboring checkers.
        const inset = (salt: number) =>
          0.0038 + tileHash(file, rank, salt) * 0.0054 + tileBevelSize;
        const nwX = -0.5 + inset(201);
        const nwZ = -0.5 + inset(203);
        const neX = 0.5 - inset(207);
        const neZ = -0.5 + inset(211);
        const seX = 0.5 - inset(213);
        const seZ = 0.5 - inset(217);
        const swX = -0.5 + inset(223);
        const swZ = 0.5 - inset(227);

        // Subtle hand-planed organic bow/camber along each of the 4 checker sides
        const topMidZ = (nwZ + neZ) * 0.5 + (tileHash(file, rank, 233) - 0.5) * 0.0032;
        const rightMidX = (neX + seX) * 0.5 + (tileHash(file, rank, 239) - 0.5) * 0.0032;
        const botMidZ = (seZ + swZ) * 0.5 + (tileHash(file, rank, 241) - 0.5) * 0.0032;
        const leftMidX = (swX + nwX) * 0.5 + (tileHash(file, rank, 251) - 0.5) * 0.0032;

        const checkerShape = new THREE.Shape();
        checkerShape.moveTo(nwX, nwZ);
        checkerShape.quadraticCurveTo((nwX + neX) * 0.5, topMidZ, neX, neZ);
        checkerShape.quadraticCurveTo(rightMidX, (neZ + seZ) * 0.5, seX, seZ);
        checkerShape.quadraticCurveTo((seX + swX) * 0.5, botMidZ, swX, swZ);
        checkerShape.quadraticCurveTo(leftMidX, (swZ + nwZ) * 0.5, nwX, nwZ);

        const tileGeo = new THREE.ExtrudeGeometry(checkerShape, {
          depth: tileDepth,
          curveSegments: 2,
          steps: 1,
          bevelEnabled: true,
          bevelThickness: tileBevelThickness,
          bevelSize: tileBevelSize,
          bevelSegments: 2,
        });
        tileGeo.rotateX(Math.PI / 2);

        // Per-checker unique marquetry veneer + full 3D side-wall block grain UVs
        const posAttr = tileGeo.getAttribute('position') as THREE.BufferAttribute;
        const uvAttr = tileGeo.getAttribute('uv') as THREE.BufferAttribute;
        const scaleU = (0.52 + h3 * 0.44) * (h5 >= 0.5 ? -1 : 1);
        const scaleV = (0.54 + h4 * 0.44) * (h6 >= 0.5 ? -1 : 1);
        const cutAngle = (h7 - 0.5) * 0.34;
        const cosA = Math.cos(cutAngle);
        const sinA = Math.sin(cutAngle);
        const du = h1 * 0.91;
        const dv = h2 * 0.91;
        for (let vi = 0; vi < posAttr.count; vi++) {
          const vx = posAttr.getX(vi);
          const vy = posAttr.getY(vi);
          const vz = posAttr.getZ(vi);
          const cu = (vx + vy * 0.82) * scaleU;
          const cv = (vz + vy * 0.68) * scaleV;
          const ru = cu * cosA - cv * sinA + 0.5 + du;
          const rv = cu * sinA + cv * cosA + 0.5 + dv;
          uvAttr.setXY(vi, ru, rv);
        }
        uvAttr.needsUpdate = true;
        tileGeo.computeVertexNormals();

        let cr: number;
        let cg: number;
        let cb: number;
        if (isLight) {
          // Subtle per-checker aged sycamore/maple variation kept calm so bright thinking lines stand out
          const lum = 0.915 + (h2 - 0.5) * 0.125;
          const warm = (h6 - 0.5) * 0.038;
          cr = Math.min(0.99, lum + warm * 0.85);
          cg = Math.min(0.98, lum + warm * 0.42);
          cb = Math.max(0.83, lum - warm * 0.45);
        } else {
          // Hand-inlaid dark roasted walnut veneer variation from checker to checker
          const lum = 0.91 + (h2 - 0.5) * 0.18;
          const warm = (h6 - 0.5) * 0.055;
          cr = Math.min(1.02, lum + warm);
          cg = Math.min(0.99, lum + warm * 0.34);
          cb = Math.max(0.76, lum - warm * 0.58);
        }

        const posCount = posAttr.count;
        const colors = new Float32Array(posCount * 3);
        for (let vi = 0; vi < posCount; vi++) {
          const vy = posAttr.getY(vi);
          // Subtle depth shading on the extruded 3D side walls & underside so block thickness reads crisply
          const sideShade =
            vy < -0.008 ? 0.84 + 0.11 * Math.max(0, 1 + vy / (tileDepth + tileBevelThickness)) : 1.0;
          colors[vi * 3] = cr * sideShade;
          colors[vi * 3 + 1] = cg * sideShade;
          colors[vi * 3 + 2] = cb * sideShade;
        }
        tileGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
        this.tileGeometries.push(tileGeo);

        const jitterX = (h8 - 0.5) * 0.0024;
        const jitterZ = (h9 - 0.5) * 0.0024;
        const tileTopY = BOARD_TOP_Y + (h10 - 0.5) * 0.0014;
        const microYaw = (tileHash(file, rank, 257) - 0.5) * 0.0056;

        const tile = new THREE.Mesh(tileGeo, variantList[variantIdx]);
        tile.position.set(x + jitterX, tileTopY - tileBevelThickness, z + jitterZ);
        tile.rotation.y = (h4 >= 0.5 ? Math.PI : 0) + microYaw;
        tile.userData.isBoardTile = true;
        tile.castShadow = this.enableShadows;
        tile.receiveShadow = this.enableShadows;
        this.boardGroup.add(tile);

        const radialDist = Math.hypot(x, z);
        const rMin = Math.SQRT1_2; // 0.7071 at d4, e4, d5, e5
        const rMax = 3.5 * Math.SQRT2; // 4.9497 at a1, h1, a8, h8
        const radialNorm = THREE.MathUtils.clamp((radialDist - rMin) / (rMax - rMin), 0, 1);
        const angle = Math.atan2(z, x);
        // Radial tangent axis (-sin(angle), 0, cos(angle)) for outward circular wave slope pitching
        const waveAxisX = -Math.sin(angle);
        const waveAxisZ = Math.cos(angle);
        // 360-degree omnidirectional sideways scatter vector combining outward radial angle with rich angular fan
        const sideJitterAngle =
          (tileHash(file, rank, 263) - 0.5) * (1.55 - 0.45 * radialNorm);
        const sideAngle = angle + sideJitterAngle;
        const sideSpeedHash = tileHash(file, rank, 269);
        const sideLoftHash = tileHash(file, rank, 277);
        const waveAzimuthMod = Math.sin(angle * 2 + radialDist * 0.85) * 0.055 * radialNorm;
        const releaseDelay = 0.28 + radialNorm * 1.96 + waveAzimuthMod + h5 * 0.065;
        const spinSignX = h1 >= 0.5 ? 1 : -1;
        const spinSignZ = h6 >= 0.5 ? 1 : -1;
        const tileRec: BoardSquareTileRecord = {
          mesh: tile,
          file,
          rank,
          square,
          restPos: tile.position.clone(),
          restQuat: tile.quaternion.clone(),
          radialDist,
          radialNorm,
          angle,
          waveAxisX,
          waveAxisZ,
          sideDirX: Math.cos(sideAngle),
          sideDirZ: Math.sin(sideAngle),
          sideSpeed: 2.35 + sideSpeedHash * 2.85 + radialNorm * 0.85,
          sideImpulse: 0.72 + h9 * 0.68,
          loftVelY: 0.14 + sideLoftHash * 0.34,
          releaseDelay,
          swayPhase: h3 * Math.PI * 2,
          swayAmpX: 0.16 + h7 * 0.22,
          swayAmpZ: 0.16 + h8 * 0.22,
          tumbleVelX: spinSignX * (1.05 + h1 * 1.35),
          tumbleVelY: (h2 - 0.5) * 1.75,
          tumbleVelZ: spinSignZ * (1.05 + h6 * 1.35),
        };
        this.boardSquareTiles.push(tileRec);
        this.boardTileBySquare.set(square, tileRec);

        const hit = new THREE.Mesh(hitboxGeo, hitboxMat);
        hit.rotation.x = -Math.PI / 2;
        hit.position.set(x, BOARD_TOP_Y + 0.015, z);
        hit.layers.set(1);
        hit.userData = { square };
        this.hitboxes.push(hit);
        this.boardGroup.add(hit);
      }
    }
  }

  private rebuildCoordinates(
    textColor: string,
    frameGrainHex = '#281409',
    envIntensity = 0.1,
  ): void {
    const disposedMats = new Set<THREE.Material>();
    while (this.coordGroup.children.length > 0) {
      const child = this.coordGroup.children[0] as THREE.Mesh;
      this.coordGroup.remove(child);
      child.geometry.dispose();
      const mat = child.material as THREE.Material;
      if (!disposedMats.has(mat)) {
        disposedMats.add(mat);
        mat.dispose();
      }
    }
    this.coordMaterials = [];

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    // Build a 6-slice volumetric 3D glyph BufferGeometry (z = 0 .. -0.048):
    // - Normal play draws only the top slice (drawRange 0..6) so appearance & fill-rate are 100% unchanged.
    // - Decomposition activates all 6 slices (drawRange 0..36) so detached falling A-H / 1-8 glyphs
    //   exhibit genuine 3D carved inlay thickness from every tumbling angle.
    const refPlane = new THREE.PlaneGeometry(0.37, 0.37);
    const refPos = refPlane.attributes.position as THREE.BufferAttribute;
    const refUv = refPlane.attributes.uv as THREE.BufferAttribute;
    const sliceCount = 6;
    const glyphDepth = 0.048;
    const positions = new Float32Array(sliceCount * 4 * 3);
    const normals = new Float32Array(sliceCount * 4 * 3);
    const uvs = new Float32Array(sliceCount * 4 * 2);
    const colors = new Float32Array(sliceCount * 4 * 3);
    const indices = new Uint16Array(sliceCount * 6);

    for (let s = 0; s < sliceCount; s++) {
      const zOff = -(s / (sliceCount - 1)) * glyphDepth;
      const isTop = s === 0;
      const isBack = s === sliceCount - 1;
      const cr = isTop ? 1.0 : isBack ? 0.92 : 0.76;
      const cg = isTop ? 1.0 : isBack ? 0.85 : 0.63;
      const cb = isTop ? 1.0 : isBack ? 0.74 : 0.47;

      for (let v = 0; v < 4; v++) {
        const dstV = s * 4 + v;
        const px = refPos.getX(v);
        const py = refPos.getY(v);
        positions[dstV * 3] = px;
        positions[dstV * 3 + 1] = py;
        positions[dstV * 3 + 2] = zOff;

        if (isTop || isBack) {
          normals[dstV * 3] = 0;
          normals[dstV * 3 + 1] = 0;
          normals[dstV * 3 + 2] = 1;
        } else {
          const nx = Math.sign(px) * 0.62;
          const ny = Math.sign(py) * 0.62;
          const nz = 0.48;
          const nLen = Math.hypot(nx, ny, nz) || 1;
          normals[dstV * 3] = nx / nLen;
          normals[dstV * 3 + 1] = ny / nLen;
          normals[dstV * 3 + 2] = nz / nLen;
        }

        uvs[dstV * 2] = refUv.getX(v);
        uvs[dstV * 2 + 1] = refUv.getY(v);

        colors[dstV * 3] = cr;
        colors[dstV * 3 + 1] = cg;
        colors[dstV * 3 + 2] = cb;
      }

      const baseV = s * 4;
      const baseI = s * 6;
      indices[baseI] = baseV;
      indices[baseI + 1] = baseV + 2;
      indices[baseI + 2] = baseV + 1;
      indices[baseI + 3] = baseV + 2;
      indices[baseI + 4] = baseV + 3;
      indices[baseI + 5] = baseV + 1;
    }
    refPlane.dispose();

    const plaqueGeo = new THREE.BufferGeometry();
    plaqueGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    plaqueGeo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    plaqueGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    plaqueGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    plaqueGeo.setIndex(new THREE.BufferAttribute(indices, 1));
    plaqueGeo.computeBoundingSphere();

    const matByLabel = new Map<string, THREE.MeshStandardMaterial>();

    const getEmbossedMaterial = (label: string): THREE.MeshStandardMaterial => {
      const existing = matByLabel.get(label);
      if (existing) return existing;

      const maps = createEmbossedCoordinateMaps(label, textColor, frameGrainHex, maxAniso);
      // Mobile fallback: MeshStandardMaterial on Android/iOS; MeshPhysicalMaterial on PC
      const mat = this.isMobileDevice
        ? new THREE.MeshStandardMaterial({
            map: maps.map,
            bumpMap: maps.bumpMap,
            bumpScale: 0.017,
            roughnessMap: maps.roughnessMap,
            roughness: 0.68,
            metalness: 0.0,
            envMapIntensity: envIntensity * 1.15,
            transparent: true,
            opacity: 0.94,
            alphaTest: 0.004,
            vertexColors: true,
            side: THREE.DoubleSide,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -2,
          })
        : new THREE.MeshPhysicalMaterial({
            map: maps.map,
            bumpMap: maps.bumpMap,
            bumpScale: 0.019,
            roughnessMap: maps.roughnessMap,
            roughness: 0.66,
            metalness: 0.0,
            clearcoat: 0.06,
            clearcoatRoughness: 0.55,
            envMapIntensity: envIntensity * 1.25,
            transparent: true,
            opacity: 0.94,
            alphaTest: 0.004,
            vertexColors: true,
            side: THREE.DoubleSide,
            depthWrite: false,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -2,
          });
      matByLabel.set(label, mat);
      this.coordMaterials.push(mat);
      return mat;
    };

    const placePlaque = (label: string, x: number, z: number, rotZ: number) => {
      const mat = getEmbossedMaterial(label);
      const geo = plaqueGeo.clone();
      geo.setDrawRange(0, 6);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.rotation.z = rotZ;
      // Flush right onto the oiled walnut frame top (y = 0.0604) so the carved groove sits into the wood
      mesh.position.set(x, 0.0607, z);
      mesh.receiveShadow = this.enableShadows;
      mesh.userData = { coordLabel: label };
      this.coordGroup.add(mesh);
    };

    for (let i = 0; i < 8; i++) {
      const fileLabel = FILES[i].toUpperCase();
      const rankLabel = RANKS[i];
      const posX = i - 3.5;
      const posZ = 3.5 - i;
      placePlaque(fileLabel, posX, 4.22, 0);
      placePlaque(fileLabel, posX, -4.22, Math.PI);
      placePlaque(rankLabel, -4.22, posZ, 0);
      placePlaque(rankLabel, 4.22, posZ, Math.PI);
    }
    plaqueGeo.dispose();
  }

  private buildOverlays(): void {
    const makeRing = (inner: number, outer: number, color: number, opacity: number) => {
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(inner, outer, 36),
        new THREE.MeshBasicMaterial({
          color,
          side: THREE.DoubleSide,
          transparent: true,
          opacity,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = BOARD_TOP_Y + 0.022;
      mesh.visible = false;
      return mesh;
    };

    const makeSquarePlate = (color: number, opacity: number) => {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(0.95, 0.95),
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = BOARD_TOP_Y + 0.018;
      mesh.visible = false;
      return mesh;
    };

    this.hoverRing = makeRing(0.39, 0.45, 0xd8f0ff, 0.55);
    this.selectedRing = makeRing(0.37, 0.46, 0x9ad8ff, 0.94);
    this.checkRing = makeRing(0.34, 0.47, 0xef4444, 0.92);
    this.lastFromPlate = makeSquarePlate(0x93d5ff, 0.24);
    this.lastToPlate = makeSquarePlate(0xa8e0ff, 0.34);

    this.overlayGroup.add(
      this.lastFromPlate,
      this.lastToPlate,
      this.hoverRing,
      this.selectedRing,
      this.checkRing,
      this.legalMarkerGroup,
      this.speechHighlightGroup,
    );
  }

  public setSkin(skinId: BoardSkinId): void {
    if (this.webglUnavailable || this.currentSkinId === skinId) return;
    this.currentSkinId = skinId;
    this.requestRender();
  }

  public setLightingMood(moodId: LightingMood): void {
    if (this.webglUnavailable || this.currentMood === moodId) return;
    this.currentMood = moodId;
    this.requestRender();
  }

  public getShadowsEnabled(): boolean {
    return this.enableShadows;
  }

  public setShadowsEnabled(enabled: boolean): void {
    if (this.webglUnavailable || this.disposed || this.enableShadows === enabled) return;
    this.enableShadows = enabled;
    this.renderer.shadowMap.enabled = enabled;
    this.renderer.shadowMap.needsUpdate = true;
    this.keyLight.castShadow = enabled;
    this.pieceContactShadowMat.opacity = enabled ? 0.36 : 0.54;

    for (const child of this.boardGroup.children) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh) continue;
      if (mesh.userData.isBoardSlab) {
        mesh.castShadow = enabled;
        mesh.receiveShadow = enabled;
      } else if (mesh.userData.isBoardTile) {
        mesh.receiveShadow = enabled;
      }
    }

    const updatePieceGroupShadows = (parent: THREE.Group) => {
      for (const groupObj of parent.children) {
        const pieceGroup = groupObj as THREE.Group;
        for (const sub of pieceGroup.children) {
          const mesh = sub as THREE.Mesh;
          if (!mesh.isMesh || mesh.material === this.pieceContactShadowMat) continue;
          const eligible = Boolean(mesh.userData.shadowEligible);
          mesh.castShadow = eligible && enabled;
          mesh.receiveShadow = eligible && enabled;
        }
      }
    };
    updatePieceGroupShadows(this.pieceGroup);
    updatePieceGroupShadows(this.capturedGroup);
    updatePieceGroupShadows(this.captureSweepGroup);

    const markSetNeedsUpdate = (set: PieceMaterialSet) => {
      set.body.needsUpdate = true;
      set.collar.needsUpdate = true;
      set.groove.needsUpdate = true;
    };
    this.frameMat.needsUpdate = true;
    this.lightSquareMats.forEach((m) => {
      m.needsUpdate = true;
    });
    this.darkSquareMats.forEach((m) => {
      m.needsUpdate = true;
    });
    markSetNeedsUpdate(this.whitePieceMats);
    markSetNeedsUpdate(this.blackPieceMats);
    markSetNeedsUpdate(this.whiteDangerMats);
    markSetNeedsUpdate(this.whiteAttackerMats);
    markSetNeedsUpdate(this.blackDangerMats);
    markSetNeedsUpdate(this.blackAttackerMats);

    this.requestRender();
  }

  public getPowerSaveMode(): boolean {
    return this.powerSaveMode;
  }

  public setPowerSaveMode(enabled: boolean): void {
    if (this.webglUnavailable || this.disposed || this.powerSaveMode === enabled) return;
    this.powerSaveMode = enabled;

    const dpr =
      enabled || this.isSoftwareGl
        ? 1
        : this.isMobileDevice
          ? Math.min(window.devicePixelRatio || 1, 1.5)
          : Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(dpr);
    const w = Math.max(this.container.clientWidth || window.innerWidth, 1);
    const h = Math.max(this.container.clientHeight || window.innerHeight, 1);
    this.renderer.setSize(w, h);

    this.controls.enableDamping = !this.isSoftwareGl && !enabled;

    if (enabled) {
      // Snap any in-flight non-essential piece, camera, arrow, search-tree, and highlight animations
      if (this.animations.length > 0) {
        for (const anim of this.animations) {
          anim.obj.position.copy(anim.endPos);
          anim.obj.quaternion.copy(anim.origQuat);
        }
        this.animations = [];
      }
      this.finalizeCaptureSweeps();

      if (this.camGoalPos && this.camGoalTarget) {
        this.camera.position.copy(this.camGoalPos);
        this.controls.target.copy(this.camGoalTarget);
        this.camGoalPos = null;
        this.camGoalTarget = null;
        this.controls.update();
      }

      if (this.arrowFadeActive) {
        this.arrowFadeActive = false;
        const doneCb = this.arrowFadeCompleteCb;
        this.arrowFadeCompleteCb = null;
        this.syncArrows([]);
        doneCb?.();
      }

      if (this.treeSweepPhase === 'developing' && this.treeSweepMesh) {
        this.treeVisibleEdgesFloat = this.treeSweepTotalEdges;
        this.treeSweepMesh.geometry.setDrawRange(0, this.treeSweepTotalEdges * 6);
        (this.treeSweepMesh.material as THREE.LineBasicMaterial).opacity = 0.96;
        if (this.treeFinalized) {
          this.treeSweepPhase = 'holding';
          const devCb = this.treeDevelopedCb;
          this.treeDevelopedCb = null;
          devCb?.();
          if (this.treeHoldDurationSec > 0) {
            this.treeHoldTimer = window.setTimeout(() => {
              this.treeHoldTimer = 0;
              if (this.disposed || this.treeSweepPhase !== 'holding') return;
              const doneCb = this.treeSweepCompleteCb;
              this.stopSearchTreeThinLines();
              doneCb?.();
            }, Math.max(50, Math.round(this.treeHoldDurationSec * 1000)));
          }
        }
      } else if (this.treeSweepPhase === 'fading' && this.treeSweepMesh) {
        const doneCb = this.treeSweepCompleteCb;
        this.stopSearchTreeThinLines();
        doneCb?.();
      }

      for (const child of this.speechHighlightGroup.children) {
        if (child.userData.isSpeechRing) {
          child.scale.set(1, 1, 1);
        }
      }
      for (const item of this.activeSpeechHighlights) {
        const entry = this.pieceMap.get(item.square);
        if (entry) {
          entry.group.position.y = BOARD_TOP_Y;
        }
      }
    } else if (this.powerSaveTimerId) {
      window.clearTimeout(this.powerSaveTimerId);
      this.powerSaveTimerId = 0;
      this.renderBusy = false;
    }

    this.requestRender();
  }

  public setAngelOverlayVisible(visible: boolean): void {
    if (this.webglUnavailable || this.disposed || this.angelOverlayVisible === visible) return;
    this.angelOverlayVisible = visible;
    this.userAdjustedCamera = false;
    const w = Math.max(this.container.clientWidth || window.innerWidth, 1);
    const h = Math.max(this.container.clientHeight || window.innerHeight, 1);
    const pose = this.frameCameraPoseForViewport(this.currentPreset, w, h);
    this.camGoalPos = null;
    this.camGoalTarget = null;
    this.camera.position.copy(pose.pos);
    this.controls.target.copy(pose.target);
    this.controls.update();
    this.emitUpperRightVoid(w, h, pose.pos, pose.target);
    this.requestRender();
  }

  public setCameraPivotLocked(locked: boolean): void {
    this.cameraPivotLocked = locked;
    if (this.controls) {
      this.controls.enableRotate = !locked;
      this.controls.enableZoom = !locked;
      this.controls.enabled = !locked;
    }
    if (this.renderer?.domElement && !this.dragOriginSquare) {
      this.renderer.domElement.style.cursor = this.hoveredSquare
        ? 'pointer'
        : locked
          ? 'default'
          : 'grab';
    }
  }

  public setCameraPreset(preset: CameraPreset, immediate = false): void {
    if (this.webglUnavailable) return;
    this.currentPreset = preset;
    this.userAdjustedCamera = false;
    const w = Math.max(this.container.clientWidth || window.innerWidth, 1);
    const h = Math.max(this.container.clientHeight || window.innerHeight, 1);
    const pose = this.frameCameraPoseForViewport(preset, w, h);
    if (immediate || this.powerSaveMode) {
      this.camGoalPos = null;
      this.camGoalTarget = null;
      this.camera.position.copy(pose.pos);
      this.controls.target.copy(pose.target);
      this.controls.update();
    } else {
      this.camGoalPos = pose.pos;
      this.camGoalTarget = pose.target;
    }
    this.emitUpperRightVoid(w, h, pose.pos, pose.target);
    this.requestRender();
  }

  public syncState(
    state: SceneVisualState,
    animateFromMove?: { from: string; to: string } | null,
  ): void {
    if (this.webglUnavailable) return;
    this.latestSyncedState = state;
    if (this.resignDecompositionActive || this.antiEntropyActive) {
      return;
    }
    if (this.calcPreviewActive) {
      this.calcPreviewRestoreState = state;
      return;
    }
    this.applyVisualState(state, animateFromMove || null);
  }

  private applyVisualState(
    state: SceneVisualState,
    animateFromMove: { from: string; to: string } | null,
  ): void {
    this.coordGroup.visible = state.showCoordinates;
    this.syncPieces(state.fen, animateFromMove, undefined, state.pendingPromotionStep ?? null);
    this.syncOverlays(state);
    this.syncSpeechHighlights(state.speechHighlights || []);

    const arrows: SuggestionArrow[] = [];
    if (state.suggestionArrows && state.suggestionArrows.length > 0) {
      arrows.push(...state.suggestionArrows);
    } else if (state.bestMoveArrow) {
      arrows.push({
        from: state.bestMoveArrow.from,
        to: state.bestMoveArrow.to,
        kind: 'secondary',
      });
    }
    this.syncArrows(arrows);
    this.requestRender();
  }

  /**
   * Animates up to 3 candidate branches Chess Angel tested at an unhurried, step-by-step pace:
   * - Marks each branch with its own distinct flat 2D arrow color (Branch 1 Gold, Branch 2 Cyan, Branch 3 Rose).
   * - After Branch 1 and after Branch 2, pauses and waits for the player's click confirmation
   *   ("Seen & Understood") before playing the next branch.
   * - After the final branch completes, holds all colored arrows for 1.2s on finalFen, then fades them away.
   */
  public playCalculationPreview(
    report: BotSearchReport,
    finalFen: string,
    callbacks?: {
      onBranchChange?: (
        branchIndex: number,
        totalBranches: number,
        pvSan: string[],
        waitingForConfirm?: boolean,
      ) => void;
      onWaitForBranchConfirm?: (
        completedBranchIndex: number,
        totalBranches: number,
        pvSan: string[],
      ) => void;
      onComplete?: () => void;
    },
  ): void {
    if (this.webglUnavailable) return;
    this.stopCalculationPreview(false);
    this.stopSearchTreeThinLines();

    let effectiveRootFen = report.rootFen || finalFen;
    let branches = report.triedLines
      .map((l) => {
        const pvUci =
          l.pvUci && l.pvUci.length > 0
            ? l.pvUci
            : l.bestMoveUci && l.bestMoveUci.length >= 4
              ? [l.bestMoveUci]
              : [];
        return { ...l, pvUci };
      })
      .filter((l) => {
        if (l.pvUci.length === 0) return false;
        const uci = l.pvUci[0];
        if (!uci || uci.length < 4) return false;
        try {
          const probe = new Chess(effectiveRootFen);
          const mv = probe.move({
            from: uci.slice(0, 2),
            to: uci.slice(2, 4),
            promotion: (uci.slice(4, 5) || undefined) as PieceType | undefined,
          });
          return Boolean(mv);
        } catch {
          return false;
        }
      })
      .slice(0, 3);

    // Fallback: if rootFen had no matching legal branches, synthesize up to 3 legal lines from finalFen
    if (branches.length === 0) {
      try {
        const fallbackChess = new Chess(finalFen);
        const legalMoves = fallbackChess.moves({ verbose: true });
        if (legalMoves.length > 0) {
          effectiveRootFen = finalFen;
          const ordered = [...legalMoves].sort(
            (a, b) => Number(Boolean(b.captured)) - Number(Boolean(a.captured)),
          );
          branches = ordered.slice(0, 3).map((mv, idx) => {
            const sim = new Chess(finalFen);
            const uciList: string[] = [];
            const sanList: string[] = [];
            const first = sim.move({ from: mv.from, to: mv.to, promotion: mv.promotion });
            if (first) {
              uciList.push(`${first.from}${first.to}${first.promotion || ''}`);
              sanList.push(first.san);
              const replies = sim.moves({ verbose: true });
              if (replies.length > 0) {
                const replyPick = replies.find((r) => r.captured) || replies[0];
                const second = sim.move({
                  from: replyPick.from,
                  to: replyPick.to,
                  promotion: replyPick.promotion,
                });
                if (second) {
                  uciList.push(`${second.from}${second.to}${second.promotion || ''}`);
                  sanList.push(second.san);
                }
              }
            }
            return {
              multipv: idx + 1,
              scoreCp: 0,
              mateIn: null,
              pvSan: sanList,
              pvUci: uciList,
              bestMoveUci: uciList[0] || `${mv.from}${mv.to}${mv.promotion || ''}`,
            };
          });
        }
      } catch {
        // Ignore invalid fallback FEN
      }
    }

    if (branches.length === 0) {
      callbacks?.onComplete?.();
      return;
    }

    const trialKinds: Array<'trial-1' | 'trial-2' | 'trial-3'> = [
      'trial-1',
      'trial-2',
      'trial-3',
    ];

    this.calcPreviewActive = true;
    this.calcWaitingForClick = false;
    this.calcNextBranchFn = null;
    this.arrowFadeActive = false;
    this.arrowFadeCompleteCb = null;
    this.calcPreviewRestoreState = this.latestSyncedState
      ? { ...this.latestSyncedState, fen: finalFen }
      : null;

    // Clear selection & speech markers while demonstrating candidate branches
    this.selectedRing.visible = false;
    while (this.legalMarkerGroup.children.length > 0) {
      this.legalMarkerGroup.remove(this.legalMarkerGroup.children[0]);
    }
    this.syncSpeechHighlights([]);

    const completedTrialArrows: SuggestionArrow[] = [];

    const finishAllBranches = () => {
      if (this.disposed || !this.calcPreviewActive) return;
      const allTrialArrowsSnapshot = [...completedTrialArrows];

      this.syncPieces(effectiveRootFen, null);
      const chosenHint =
        effectiveRootFen !== finalFen && report.bestMoveUci && report.bestMoveUci.length >= 4
          ? { from: report.bestMoveUci.slice(0, 2), to: report.bestMoveUci.slice(2, 4) }
          : null;

      this.syncPieces(finalFen, chosenHint, 0.78);
      const restore = this.calcPreviewRestoreState || this.latestSyncedState;
      if (restore) {
        this.syncOverlays({ ...restore, fen: finalFen });
      }
      this.syncArrows(allTrialArrowsSnapshot);
      callbacks?.onBranchChange?.(0, branches.length, ['All branches shown'], false);
      this.requestRender();

      const fadeStartTimer = window.setTimeout(() => {
        if (this.disposed || !this.calcPreviewActive) return;
        this.calcPreviewTimers = [];
        this.arrowFadeActive = true;
        this.arrowFadeElapsed = 0;
        this.arrowFadeDuration = 1.05;
        this.arrowFadeCompleteCb = () => {
          this.calcPreviewActive = false;
          this.calcWaitingForClick = false;
          this.calcNextBranchFn = null;
          const rest = this.calcPreviewRestoreState || this.latestSyncedState;
          if (rest) {
            this.applyVisualState({ ...rest, fen: finalFen }, null);
          } else {
            this.syncArrows([]);
            this.requestRender();
          }
          callbacks?.onComplete?.();
        };
        this.requestRender();
      }, 2200);
      this.calcPreviewTimers.push(fadeStartTimer);
    };

    const runBranch = (branchIdx: number) => {
      if (this.disposed || !this.calcPreviewActive) return;
      for (const id of this.calcPreviewTimers) {
        window.clearTimeout(id);
      }
      this.calcPreviewTimers = [];
      this.calcWaitingForClick = false;
      this.calcNextBranchFn = null;

      const line = branches[branchIdx];
      if (!line) {
        finishAllBranches();
        return;
      }

      const trialKind = trialKinds[branchIdx] || 'trial-1';
      const plies = line.pvUci.slice(0, 4);
      const snapshotBeforeBranch = [...completedTrialArrows];

      // Derive SAN labels if pvSan is missing or shorter than pvUci
      const sanCheck = new Chess(effectiveRootFen);
      const computedSan: string[] = [];
      for (const u of plies) {
        if (u.length < 4) break;
        try {
          const mv = sanCheck.move({
            from: u.slice(0, 2),
            to: u.slice(2, 4),
            promotion: (u.slice(4, 5) || undefined) as PieceType | undefined,
          });
          if (!mv) break;
          computedSan.push(mv.san);
        } catch {
          break;
        }
      }
      const pvSanSlice =
        line.pvSan && line.pvSan.length > 0 ? line.pvSan.slice(0, 4) : computedSan;

      // Reset pieces to effectiveRootFen at the start of this branch while keeping prior branch arrows visible
      this.syncPieces(effectiveRootFen, null);
      this.lastFromPlate.visible = false;
      this.lastToPlate.visible = false;
      this.syncArrows(snapshotBeforeBranch);
      callbacks?.onBranchChange?.(branchIdx + 1, branches.length, pvSanSlice, false);
      this.requestRender();

      let delayMs = 520;
      const sim = new Chess(effectiveRootFen);

      for (let p = 0; p < plies.length; p++) {
        const uci = plies[p];
        if (uci.length < 4) break;
        const from = uci.slice(0, 2);
        const to = uci.slice(2, 4);
        const promotion = (uci.slice(4, 5) || undefined) as PieceType | undefined;
        let stepFen = '';
        try {
          const mv = sim.move({ from, to, promotion });
          if (!mv) break;
          stepFen = sim.fen();
        } catch {
          break;
        }

        if (p === 0) {
          completedTrialArrows.push({
            from,
            to,
            kind: trialKind,
            opacityScale: 1,
          });
        }

        const arrowsForStep: SuggestionArrow[] =
          p === 0
            ? [...completedTrialArrows]
            : [
                ...completedTrialArrows,
                {
                  from,
                  to,
                  kind: trialKind,
                  opacityScale: 0.72,
                },
              ];

        const plyTimer = window.setTimeout(() => {
          if (this.disposed || !this.calcPreviewActive) return;
          // Slow, deliberate 0.96s piece glide per ply
          this.syncPieces(stepFen, { from, to }, 0.96);
          squareToWorld(from, _tmpVec);
          this.lastFromPlate.position.set(_tmpVec.x, BOARD_TOP_Y + 0.018, _tmpVec.z);
          this.lastFromPlate.visible = true;
          squareToWorld(to, _tmpVec);
          this.lastToPlate.position.set(_tmpVec.x, BOARD_TOP_Y + 0.018, _tmpVec.z);
          this.lastToPlate.visible = true;
          this.syncArrows(arrowsForStep);
          this.requestRender();
        }, delayMs);
        this.calcPreviewTimers.push(plyTimer);

        // Generous 1.65s between plies so every step of the branch is easy to absorb
        delayMs += 1650;
      }

      // Pause after the branch's final move lands:
      // - For Branch 1 and Branch 2 (when another branch follows), or when there is only 1 branch total,
      //   pause & wait for player's click confirmation so the branch never disappears unseen!
      // - For the final branch of a multi-branch set, pause 1.6s so the final board position is clear, then settle & fade.
      const endOfBranchTimer = window.setTimeout(() => {
        if (this.disposed || !this.calcPreviewActive) return;
        if (branchIdx < branches.length - 1) {
          this.calcWaitingForClick = true;
          this.calcNextBranchFn = () => runBranch(branchIdx + 1);
          callbacks?.onBranchChange?.(branchIdx + 1, branches.length, pvSanSlice, true);
          callbacks?.onWaitForBranchConfirm?.(branchIdx + 1, branches.length, pvSanSlice);
          this.requestRender();
        } else if (branches.length === 1) {
          this.calcWaitingForClick = true;
          this.calcNextBranchFn = () => finishAllBranches();
          callbacks?.onBranchChange?.(1, 1, pvSanSlice, true);
          this.requestRender();
        } else {
          const finalSettleTimer = window.setTimeout(() => {
            finishAllBranches();
          }, 1600);
          this.calcPreviewTimers.push(finalSettleTimer);
        }
      }, delayMs + 250);
      this.calcPreviewTimers.push(endOfBranchTimer);
    };

    runBranch(0);
  }

  /**
   * Advances to the next candidate branch when the player clicks to confirm
   * they have seen and understood the current branch.
   */
  public confirmNextCalculationBranch(): boolean {
    if (!this.calcPreviewActive || !this.calcWaitingForClick || !this.calcNextBranchFn) {
      return false;
    }
    const next = this.calcNextBranchFn;
    this.calcWaitingForClick = false;
    this.calcNextBranchFn = null;
    next();
    return true;
  }

  public stopCalculationPreview(restoreBoard = true): void {
    if (this.calcPreviewTimers.length > 0) {
      for (const id of this.calcPreviewTimers) {
        window.clearTimeout(id);
      }
      this.calcPreviewTimers = [];
    }
    const wasActive = this.calcPreviewActive || this.arrowFadeActive;
    this.calcPreviewActive = false;
    this.calcWaitingForClick = false;
    this.calcNextBranchFn = null;
    this.arrowFadeActive = false;
    this.arrowFadeCompleteCb = null;

    if (wasActive && restoreBoard && !this.disposed && !this.webglUnavailable) {
      const restore = this.calcPreviewRestoreState || this.latestSyncedState;
      if (restore) {
        this.applyVisualState(restore, null);
      }
    }
  }

  private populateSearchTreeMesh(edges: SearchTreeEdge[]): number {
    const ordered = orderSearchTreeEdgesForDisplay(edges);
    if (ordered.length === 0) {
      this.treeLastPopulatedEdges = null;
      return 0;
    }

    const vertsPerEdge = 6;
    const positions = new Float32Array(ordered.length * vertsPerEdge * 3);
    const colors = new Float32Array(ordered.length * vertsPerEdge * 3);

    const startVec = new THREE.Vector3();
    const endVec = new THREE.Vector3();
    const c = new THREE.Color();

    let writtenEdges = 0;
    for (let i = 0; i < ordered.length; i++) {
      const edge = ordered[i];
      squareToWorld(edge.from, startVec);
      squareToWorld(edge.to, endVec);
      const dx = endVec.x - startVec.x;
      const dz = endVec.z - startVec.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.2) continue;

      const dirX = dx / dist;
      const dirZ = dz / dist;
      const perpX = -dirZ;
      const perpZ = dirX;

      const lat = edge.chosen ? 0 : ((i % 7) - 3) * 0.03;
      const y = BOARD_TOP_Y + 0.028 + edge.ply * 0.004 + (edge.chosen ? 0.01 : 0);

      const sx = startVec.x + dirX * 0.12 + perpX * lat;
      const sz = startVec.z + dirZ * 0.12 + perpZ * lat;
      const ex = endVec.x - dirX * 0.1 + perpX * lat;
      const ez = endVec.z - dirZ * 0.1 + perpZ * lat;

      const barbBack = 0.105;
      const barbWing = 0.058;
      const b1x = ex - dirX * barbBack + perpX * barbWing;
      const b1z = ez - dirZ * barbBack + perpZ * barbWing;
      const b2x = ex - dirX * barbBack - perpX * barbWing;
      const b2z = ez - dirZ * barbBack - perpZ * barbWing;

      if (edge.chosen) {
        c.setHex(0xfff5a8);
      } else if (edge.ply === 0) {
        c.setHex(0xffcf5c);
      } else if (edge.ply === 1) {
        c.setHex(0x4cc9ff);
      } else if (edge.ply === 2) {
        c.setHex(0xb79cff);
      } else {
        c.setHex(0xff7a90);
      }

      const base = writtenEdges * vertsPerEdge * 3;
      positions[base + 0] = sx;
      positions[base + 1] = y;
      positions[base + 2] = sz;
      positions[base + 3] = ex;
      positions[base + 4] = y;
      positions[base + 5] = ez;

      positions[base + 6] = ex;
      positions[base + 7] = y;
      positions[base + 8] = ez;
      positions[base + 9] = b1x;
      positions[base + 10] = y;
      positions[base + 11] = b1z;

      positions[base + 12] = ex;
      positions[base + 13] = y;
      positions[base + 14] = ez;
      positions[base + 15] = b2x;
      positions[base + 16] = y;
      positions[base + 17] = b2z;

      for (let v = 0; v < vertsPerEdge; v++) {
        const cb = base + v * 3;
        const boost = v === 0 ? 0.84 : 1.0;
        colors[cb + 0] = c.r * boost;
        colors[cb + 1] = c.g * boost;
        colors[cb + 2] = c.b * boost;
      }

      writtenEdges++;
    }

    if (writtenEdges === 0) return 0;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute(
      'position',
      new THREE.BufferAttribute(positions.subarray(0, writtenEdges * vertsPerEdge * 3), 3),
    );
    geo.setAttribute(
      'color',
      new THREE.BufferAttribute(colors.subarray(0, writtenEdges * vertsPerEdge * 3), 3),
    );

    if (this.treeSweepMesh) {
      const oldGeo = this.treeSweepMesh.geometry;
      this.treeSweepMesh.geometry = geo;
      oldGeo.dispose();
      const mat = this.treeSweepMesh.material as THREE.LineBasicMaterial;
      mat.opacity = 0.96;
    } else {
      const mat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        toneMapped: false,
      });
      const mesh = new THREE.LineSegments(geo, mat);
      mesh.renderOrder = 7;
      mesh.frustumCulled = false;
      this.treeLineGroup.add(mesh);
      this.treeSweepMesh = mesh;
    }

    this.treeLastPopulatedEdges = edges;
    this.treeSweepTotalEdges = writtenEdges;
    return writtenEdges;
  }

  /**
   * Streams live search-tree growth onto the 3D board while the engine is still computing.
   */
  public updateDevelopingSearchTree(edges: SearchTreeEdge[]): void {
    if (this.webglUnavailable || this.disposed) return;
    if (this.treeHoldTimer) {
      window.clearTimeout(this.treeHoldTimer);
      this.treeHoldTimer = 0;
    }
    const count = this.populateSearchTreeMesh(edges);
    if (count === 0 || !this.treeSweepMesh) return;

    if (this.powerSaveMode) {
      this.treeVisibleEdgesFloat = count;
      this.treeFinalized = false;
      this.treeSweepPhase = 'holding';
      this.treeSweepMesh.geometry.setDrawRange(0, count * 6);
      (this.treeSweepMesh.material as THREE.LineBasicMaterial).opacity = 0.96;
      this.requestRender();
      return;
    }

    if (this.treeSweepPhase !== 'developing') {
      this.treeVisibleEdgesFloat = Math.min(3, count);
      this.treeSweepPhase = 'developing';
    }
    this.treeFinalized = false;
    this.treeDevelopRateEdgesPerSec = Math.max(95, count / 1.35);

    const vis = Math.min(count, Math.max(1, Math.ceil(this.treeVisibleEdgesFloat)));
    this.treeSweepMesh.geometry.setDrawRange(0, vis * 6);
    this.requestRender();
  }

  /**
   * Completes the live search-tree development to 100% of branches and keeps the full tree
   * visible on the screen until the player clicks (`holdSec <= 0`, the default) or for `holdSec` if positive.
   */
  public presentDevelopedSearchTree(
    edges: SearchTreeEdge[],
    opts?: {
      minDevelopSec?: number;
      holdSec?: number;
      fadeSec?: number;
      onDeveloped?: () => void;
      onComplete?: () => void;
    },
  ): void {
    if (this.webglUnavailable || this.disposed) {
      opts?.onComplete?.();
      return;
    }
    if (this.treeHoldTimer) {
      window.clearTimeout(this.treeHoldTimer);
      this.treeHoldTimer = 0;
    }

    const wasDeveloping = this.treeSweepPhase === 'developing';
    const prevShown = wasDeveloping ? this.treeVisibleEdgesFloat : 0;

    const count = this.populateSearchTreeMesh(edges);
    if (count === 0 || !this.treeSweepMesh) {
      this.stopSearchTreeThinLines();
      opts?.onComplete?.();
      return;
    }

    if (this.powerSaveMode) {
      this.treeVisibleEdgesFloat = count;
      this.treeHoldDurationSec = opts?.holdSec ?? 0;
      this.treeFadeDurationSec = 0;
      this.treeFadeElapsed = 0;
      this.treeFinalized = true;
      this.treeSweepPhase = 'holding';
      this.treeDevelopedCb = null;
      this.treeSweepCompleteCb = opts?.onComplete ?? null;
      this.treeSweepMesh.geometry.setDrawRange(0, count * 6);
      (this.treeSweepMesh.material as THREE.LineBasicMaterial).opacity = 0.96;
      this.requestRender();
      opts?.onDeveloped?.();

      if (this.treeHoldDurationSec > 0) {
        this.treeHoldTimer = window.setTimeout(() => {
          this.treeHoldTimer = 0;
          if (this.disposed || this.treeSweepPhase !== 'holding') return;
          const doneCb = this.treeSweepCompleteCb;
          this.stopSearchTreeThinLines();
          doneCb?.();
        }, Math.max(50, Math.round(this.treeHoldDurationSec * 1000)));
      }
      return;
    }

    const minDevelopSec = opts?.minDevelopSec ?? 1.35;
    const alreadyShown = wasDeveloping ? Math.min(prevShown, count * 0.78) : 0;
    this.treeVisibleEdgesFloat = alreadyShown;

    const remainingEdges = Math.max(1, count - alreadyShown);
    const remainingSec =
      alreadyShown > 0
        ? Math.max(0.6, minDevelopSec * (remainingEdges / count))
        : minDevelopSec;

    this.treeDevelopRateEdgesPerSec = remainingEdges / remainingSec;
    // Default holdSec = 0 means keep on screen indefinitely until the player clicks on the screen
    this.treeHoldDurationSec = opts?.holdSec ?? 0;
    this.treeFadeDurationSec = opts?.fadeSec ?? 0.3;
    this.treeFadeElapsed = 0;
    this.treeFinalized = true;
    this.treeSweepPhase = 'developing';
    this.treeDevelopedCb = opts?.onDeveloped ?? null;
    this.treeSweepCompleteCb = opts?.onComplete ?? null;

    const vis = Math.min(count, Math.max(1, Math.ceil(this.treeVisibleEdgesFloat)));
    this.treeSweepMesh.geometry.setDrawRange(0, vis * 6);
    this.requestRender();
  }

  /**
   * Manual search-tree trigger (develops smoothly and stays on screen until the player clicks).
   */
  public playSearchTreeThinLines(
    edges: SearchTreeEdge[],
    onComplete?: () => void,
    onDeveloped?: () => void,
  ): void {
    if (this.webglUnavailable) return;
    this.stopSearchTreeThinLines();
    this.presentDevelopedSearchTree(edges, {
      minDevelopSec: 1.25,
      holdSec: 0,
      fadeSec: 0.3,
      onDeveloped,
      onComplete,
    });
  }

  /**
   * Updates the displayed search-tree lines, opacity, and colored evaluation arrows
   * while the player calmly browses simulations or toggles "Only 3 Best Evaluations".
   */
  public setSearchTreeBrowserDisplay(opts: {
    edges: SearchTreeEdge[];
    treeOpacity?: number;
    overlayArrows?: SuggestionArrow[];
  }): void {
    if (this.webglUnavailable || this.disposed) return;
    if (this.treeHoldTimer) {
      window.clearTimeout(this.treeHoldTimer);
      this.treeHoldTimer = 0;
    }
    const count = this.populateSearchTreeMesh(opts.edges);
    if (count > 0 && this.treeSweepMesh) {
      this.treeVisibleEdgesFloat = count;
      this.treeFinalized = true;
      this.treeSweepPhase = 'holding';
      this.treeSweepMesh.geometry.setDrawRange(0, count * 6);
      const mat = this.treeSweepMesh.material as THREE.LineBasicMaterial;
      mat.opacity = opts.treeOpacity ?? 0.96;
    }
    this.syncArrows(opts.overlayArrows ?? []);
    this.requestRender();
  }

  /**
   * Projects or updates continuous thin thinking lines on the 3D board without
   * clearing or overwriting active coach/fork/best-move arrows in `arrowGroup`.
   */
  public setContinuousThinkingLines(edges: SearchTreeEdge[], treeOpacity = 0.9): void {
    if (this.webglUnavailable || this.disposed) return;
    if (this.treeHoldTimer) {
      window.clearTimeout(this.treeHoldTimer);
      this.treeHoldTimer = 0;
    }
    const count = this.populateSearchTreeMesh(edges);
    if (count > 0 && this.treeSweepMesh) {
      this.treeVisibleEdgesFloat = count;
      this.treeFinalized = true;
      this.treeSweepPhase = 'holding';
      this.treeSweepMesh.geometry.setDrawRange(0, count * 6);
      const mat = this.treeSweepMesh.material as THREE.LineBasicMaterial;
      mat.opacity = treeOpacity;
      this.requestRender();
    }
  }

  /**
   * Zero-allocation slow-motion / interactive slider scrubber: reuses the active GPU LineSegments
   * buffer whenever `edges` is unchanged and updates only `geometry.setDrawRange(0, vis * 6)`.
   */
  public scrubSearchTreeProgress(
    edges: SearchTreeEdge[],
    visibleCount: number,
    treeOpacity = 0.96,
  ): void {
    if (this.webglUnavailable || this.disposed) return;
    if (this.treeHoldTimer) {
      window.clearTimeout(this.treeHoldTimer);
      this.treeHoldTimer = 0;
    }
    if (
      this.treeLastPopulatedEdges !== edges ||
      !this.treeSweepMesh ||
      this.treeSweepTotalEdges === 0
    ) {
      const built = this.populateSearchTreeMesh(edges);
      if (built === 0 || !this.treeSweepMesh) return;
    }
    const vis = Math.max(0, Math.min(this.treeSweepTotalEdges, Math.round(visibleCount)));
    this.treeVisibleEdgesFloat = vis;
    this.treeFinalized = true;
    this.treeSweepPhase = 'holding';
    this.treeSweepMesh.geometry.setDrawRange(0, vis * 6);
    const mat = this.treeSweepMesh.material as THREE.LineBasicMaterial;
    mat.opacity = treeOpacity;
    this.requestRender();
  }

  /**
   * Dismisses the displayed full search tree when the player chooses to continue.
   */
  public confirmSearchTreeContinue(): boolean {
    if (this.treeSweepPhase === 'idle') return false;
    const doneCb = this.treeSweepCompleteCb;
    this.stopSearchTreeThinLines();
    doneCb?.();
    return true;
  }

  public stopSearchTreeThinLines(): void {
    if (this.treeHoldTimer) {
      window.clearTimeout(this.treeHoldTimer);
      this.treeHoldTimer = 0;
    }
    const wasActive = this.treeSweepPhase !== 'idle' || Boolean(this.treeSweepMesh);
    this.treeSweepPhase = 'idle';
    this.treeFinalized = false;
    this.treeVisibleEdgesFloat = 0;
    this.treeSweepTotalEdges = 0;
    this.treeLastPopulatedEdges = null;
    this.treeDevelopedCb = null;
    this.treeSweepCompleteCb = null;
    if (this.treeSweepMesh) {
      this.treeLineGroup.remove(this.treeSweepMesh);
      this.treeSweepMesh.geometry.dispose();
      (this.treeSweepMesh.material as THREE.Material).dispose();
      this.treeSweepMesh = null;
    }
    while (this.treeLineGroup.children.length > 0) {
      const child = this.treeLineGroup.children[0] as THREE.LineSegments;
      this.treeLineGroup.remove(child);
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
    if (wasActive && !this.calcPreviewActive && this.latestSyncedState) {
      const rest = this.latestSyncedState;
      const arrows: SuggestionArrow[] = [];
      if (rest.suggestionArrows && rest.suggestionArrows.length > 0) {
        arrows.push(...rest.suggestionArrows);
      } else if (rest.bestMoveArrow) {
        arrows.push({
          from: rest.bestMoveArrow.from,
          to: rest.bestMoveArrow.to,
          kind: 'secondary',
        });
      }
      this.syncArrows(arrows);
    }
    this.requestRender();
  }

  /**
   * Launches the 3D small white fluffy puppy jumping out from the left side of Chess Angel's modal,
   * scampering wildly across the chessboard while barking excitedly and tipping over every piece
   * it touches, then dashing completely off the left edge of the screen before pieces spring back up.
   */
  public triggerWildDogRun(
    modalRect?: { left: number; top: number; width: number; height: number } | null,
    soundEnabled = true,
    exitPx?: { xPx?: number; yPx?: number },
  ): void {
    if (this.webglUnavailable || !this.wildDog) return;
    this.stopWildDogRun(true);
    this.wildDogSoundMuted = !soundEnabled;

    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    if (canvasRect.width <= 0 || canvasRect.height <= 0) return;

    const raycastClientToBoardPlane = (
      clientX: number,
      clientY: number,
      fallback: THREE.Vector3,
    ): THREE.Vector3 => {
      _rayMouse.x = ((clientX - canvasRect.left) / canvasRect.width) * 2 - 1;
      _rayMouse.y = -((clientY - canvasRect.top) / canvasRect.height) * 2 + 1;
      _dogRaycaster.setFromCamera(_rayMouse, this.camera);
      const hit = new THREE.Vector3();
      if (_dogRaycaster.ray.intersectPlane(_dogPlane, hit) && hit.length() < 34) {
        return hit;
      }
      return fallback.clone();
    };

    // 1. Sample live pieces across right / center / left screen bands so Udo reliably
    //    barrels through real chess pieces regardless of camera orientation
    const piecePoints: Array<{ pos: THREE.Vector3; ndcX: number }> = [];
    for (const entry of this.pieceMap.values()) {
      _dogProj.copy(entry.group.position).project(this.camera);
      piecePoints.push({ pos: entry.group.position.clone(), ndcX: _dogProj.x });
    }
    piecePoints.sort((a, b) => b.ndcX - a.ndcX); // right-to-left on screen

    const pickZonePoint = (
      fromFrac: number,
      toFrac: number,
      fallbackX: number,
      fallbackZ: number,
    ): THREE.Vector3 => {
      if (piecePoints.length >= 3) {
        const lo = Math.floor(piecePoints.length * fromFrac);
        const hi = Math.max(lo + 1, Math.floor(piecePoints.length * toFrac));
        const slice = piecePoints.slice(lo, hi);
        const centralSlice = slice.filter((p) => Math.abs(p.pos.z) <= 2.35);
        const pool = centralSlice.length > 0 ? centralSlice : slice;
        if (pool.length > 0) {
          const picked = pool[Math.floor(Math.random() * pool.length)];
          return new THREE.Vector3(
            THREE.MathUtils.clamp(picked.pos.x, -3.3, 3.3),
            BOARD_TOP_Y,
            THREE.MathUtils.clamp(picked.pos.z, -2.1, 2.1),
          );
        }
      }
      return new THREE.Vector3(fallbackX, BOARD_TOP_Y, fallbackZ);
    };

    const wpRight = pickZonePoint(0.05, 0.36, 2.35, -0.45);
    const wpCenter = pickZonePoint(0.36, 0.68, 0.05, 0.25);
    const wpLeft = pickZonePoint(0.68, 0.96, -2.4, -0.2);

    // Keep waypoints along a smooth, natural adult-dog run curve without erratic zig-zag reversals
    wpCenter.z = THREE.MathUtils.clamp(
      wpCenter.z,
      Math.max(-2.0, wpRight.z - 0.85),
      Math.min(2.0, wpRight.z + 0.85),
    );
    wpLeft.z = THREE.MathUtils.clamp(
      wpLeft.z,
      Math.max(-2.0, wpCenter.z - 0.75),
      Math.min(2.0, wpCenter.z + 0.75),
    );

    // 2. Compute exact camera-projected world scale & elevated 3D launch position so 3D Udo
    //    matches the exact pixel size and jump height of Udo leaping out of Chess Angel's arms!
    this.camera.updateMatrixWorld();
    this.camera.getWorldDirection(_dogCamForward);
    _dogCamRight.setFromMatrixColumn(this.camera.matrixWorld, 0);
    _dogCamRight.y = 0;
    if (_dogCamRight.lengthSq() < 1e-5) {
      _dogCamRight.set(1, 0, 0);
    } else {
      _dogCamRight.normalize();
    }
    // Screen-left horizontal axis on the XZ plane so Udo always emerges horizontally from the video
    _dogLaunchLeft.copy(_dogCamRight).negate();
    _dogLaunchDepth.crossVectors(_dogUp, _dogLaunchLeft).normalize();
    this.wildDogLaunchYaw = Math.atan2(_dogLaunchLeft.x, _dogLaunchLeft.z);

    const zEyeCenter = Math.max(
      4.5,
      _tmpVec.set(0, BOARD_TOP_Y, 0).sub(this.camera.position).dot(_dogCamForward),
    );
    const zEyeRight = Math.max(
      4.5,
      _tmpVec.copy(wpRight).sub(this.camera.position).dot(_dogCamForward),
    );
    const zEyeLaunch = THREE.MathUtils.lerp(zEyeRight, zEyeCenter, 0.35);
    const halfFovTan = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const pxPerWorldUnit = canvasRect.height / Math.max(0.001, 2 * zEyeLaunch * halfFovTan);

    let startWorld: THREE.Vector3;
    if (modalRect && modalRect.width > 8 && modalRect.height > 8) {
      const portraitW = modalRect.width;
      const portraitH = Math.min(modalRect.height, modalRect.width * (752 / 560));

      // 1.2x larger starting launch scale when Udo's animation begins emerging from the portrait,
      // settling smoothly to board-running scale upon touchdown
      const computedLaunchScale = ((0.255 * portraitH) / pxPerWorldUnit) * 1.5;
      this.wildDogLaunchScale = THREE.MathUtils.clamp(computedLaunchScale * 1.2, 2.052, 2.664);
      this.wildDogScale = THREE.MathUtils.clamp(computedLaunchScale * 0.82, 1.62, 1.86);

      // Exact pixel-calibrated launch point in native 560×752 portrait coordinates
      const calibratedXPx =
        typeof exitPx?.xPx === 'number' && Number.isFinite(exitPx.xPx)
          ? THREE.MathUtils.clamp(exitPx.xPx, -80, 560)
          : 123;
      const calibratedYPx =
        typeof exitPx?.yPx === 'number' && Number.isFinite(exitPx.yPx)
          ? THREE.MathUtils.clamp(exitPx.yPx, 0, 752)
          : 361;
      const startClientX = modalRect.left + portraitW * (calibratedXPx / 560);
      const startClientY = modalRect.top + portraitH * (calibratedYPx / 752);
      _rayMouse.x = ((startClientX - canvasRect.left) / canvasRect.width) * 2 - 1;
      _rayMouse.y = -((startClientY - canvasRect.top) / canvasRect.height) * 2 + 1;
      _dogRaycaster.setFromCamera(_rayMouse, this.camera);
      const rayCos = Math.max(0.35, _dogRaycaster.ray.direction.dot(_dogCamForward));
      const launchAirPos = _dogRaycaster.ray.origin
        .clone()
        .addScaledVector(_dogRaycaster.ray.direction, zEyeLaunch / rayCos);

      startWorld = new THREE.Vector3(launchAirPos.x, BOARD_TOP_Y, launchAirPos.z);
      this.wildDogLaunchLiftY = THREE.MathUtils.clamp(
        launchAirPos.y - BOARD_TOP_Y - 0.14,
        0.04,
        5.5,
      );
    } else {
      this.wildDogScale = 1.74;
      this.wildDogLaunchScale = 2.232;
      this.wildDogLaunchLiftY = 1.58;
      const startClientX = canvasRect.left + canvasRect.width * 0.78;
      const startClientY = canvasRect.top + canvasRect.height * 0.34;
      startWorld = raycastClientToBoardPlane(
        startClientX,
        startClientY,
        new THREE.Vector3(6.8, BOARD_TOP_Y, -0.6),
      );
    }
    this.wildDog.root.scale.setScalar(this.wildDogLaunchScale);

    // Keep wpRight smoothly reachable from startWorld without forcing an abrupt diagonal kink on exit
    _tmpVec.copy(wpRight).sub(startWorld);
    const toRightFwd = _tmpVec.dot(_dogLaunchLeft);
    const toRightDepth = _tmpVec.dot(_dogLaunchDepth);
    const clampedDepth = THREE.MathUtils.clamp(toRightDepth, -1.15, 1.15);
    if (clampedDepth !== toRightDepth) {
      wpRight.addScaledVector(_dogLaunchDepth, clampedDepth - toRightDepth);
      wpRight.x = THREE.MathUtils.clamp(wpRight.x, -3.3, 3.3);
      wpRight.z = THREE.MathUtils.clamp(wpRight.z, -2.1, 2.1);
      wpCenter.z = THREE.MathUtils.clamp(
        wpCenter.z,
        Math.max(-2.0, wpRight.z - 0.85),
        Math.min(2.0, wpRight.z + 0.85),
      );
      wpLeft.z = THREE.MathUtils.clamp(
        wpLeft.z,
        Math.max(-2.0, wpCenter.z - 0.75),
        Math.min(2.0, wpCenter.z + 0.75),
      );
    }

    // Horizontal lead-out waypoint strictly along screen-left so Udo exits the video horizontally
    const horizLeadDist = THREE.MathUtils.clamp(
      toRightFwd > 1.2 ? toRightFwd * 0.46 : 1.55,
      1.25,
      2.15,
    );
    const launchHoriz = startWorld.clone().addScaledVector(_dogLaunchLeft, horizLeadDist);
    launchHoriz.y = BOARD_TOP_Y;

    // 3. Exit well past the left edge of the viewport until even full-sized Udo is completely out of sight
    const exitClientX = canvasRect.left - Math.max(210, canvasRect.width * 0.18);
    const exitClientY = canvasRect.top + canvasRect.height * 0.56;
    const exitWorld = raycastClientToBoardPlane(
      exitClientX,
      exitClientY,
      new THREE.Vector3(-10.8, BOARD_TOP_Y, THREE.MathUtils.clamp(wpLeft.z * 0.75, -1.6, 1.6)),
    );
    exitWorld.z = THREE.MathUtils.clamp(exitWorld.z, wpLeft.z - 1.4, wpLeft.z + 1.4);

    const leftRim = new THREE.Vector3().lerpVectors(wpLeft, exitWorld, 0.42);
    leftRim.y = BOARD_TOP_Y;

    this.wildDogCurve = new THREE.CatmullRomCurve3(
      [startWorld, launchHoriz, wpRight, wpCenter, wpLeft, leftRim, exitWorld],
      false,
      'centripetal',
      0.5,
    );

    this.wildDogPhase = 'running';
    this.wildDogElapsed = 0;
    this.wildDogDuration = 3.35;
    this.wildDogPhaseTimer = 0;
    this.wildDogNextBarkAt = 0.04;
    this.wildDogBarkEnv = 0;
    this.wildDogLastToppleAudioMs = 0;
    this.wildDog.resetDust();
    this.wildDog.root.position.set(
      startWorld.x,
      BOARD_TOP_Y + this.wildDogLaunchLiftY,
      startWorld.z,
    );
    this.wildDog.root.rotation.set(0, this.wildDogLaunchYaw, 0);
    this.wildDog.update(
      0,
      0,
      this.wildDog.root.position,
      BOARD_TOP_Y,
      0,
      false,
      this.camera.quaternion,
      _dogLaunchLeft,
    );
    this.wildDog.triggerLaunchSparkles(
      this.wildDog.root.position,
      _dogLaunchLeft,
      this.wildDogLaunchScale,
    );
    this.wildDog.root.visible = true;
    if (!this.wildDogSoundMuted) {
      _dogProj.copy(this.wildDog.root.position).project(this.camera);
      soundEngine.startWildDogBarkLoop(THREE.MathUtils.clamp(_dogProj.x, -0.92, 0.92));
    }
    this.requestRender();
  }

  public stopWildDogRun(restorePieces = true): void {
    soundEngine.stopWildDogBarkLoop();
    if (restorePieces && this.wildDogTippedPieces.size > 0) {
      for (const tipped of this.wildDogTippedPieces.values()) {
        tipped.group.position.copy(tipped.origPos);
        tipped.group.quaternion.copy(tipped.origQuat);
        if (tipped.contactShadow) tipped.contactShadow.visible = true;
      }
    }
    this.wildDogTippedPieces.clear();
    this.wildDogPhase = 'idle';
    this.wildDogCurve = null;
    this.wildDogElapsed = 0;
    this.wildDogPhaseTimer = 0;
    this.wildDogBarkEnv = 0;
    if (this.wildDog) {
      this.wildDog.root.visible = false;
      this.wildDog.resetDust();
    }
  }

  private applyTippedPiecePose(
    tipped: TippedPieceAnim,
    angle: number,
    slideNudge: number,
    extraLiftY = 0,
  ): void {
    const a = Math.max(0, angle);
    const sinA = Math.sin(a);
    const cosA = Math.cos(a);

    // Rigid-body pivot around the outside base rim edge (origPos + baseRadius * pushDir):
    // As the piece tilts by angle `a` around its outside edge, its base center swings
    // horizontally forward by baseRadius * (1 - cosA) and lifts vertically so that neither
    // the base bottom, the plinth lip, nor the upper head/crown ever sinks below BOARD_TOP_Y.
    const rimPivotHoriz = tipped.baseRadius * (1 - cosA);
    const lowestRelY = Math.min(
      0,
      -tipped.baseRadius * sinA,
      tipped.lipHeight * cosA - tipped.baseRadius * sinA,
      tipped.headHeight * cosA - tipped.headRadius * sinA,
    );
    const liftY = -lowestRelY + (a > 0.01 ? 0.004 : 0) + extraLiftY;
    const totalHoriz = rimPivotHoriz + slideNudge;

    tipped.group.position.set(
      tipped.origPos.x + tipped.pushDir.x * totalHoriz,
      BOARD_TOP_Y + liftY,
      tipped.origPos.z + tipped.pushDir.z * totalHoriz,
    );

    _dogTiltQuat.setFromAxisAngle(tipped.fallAxis, a);
    _dogSpinQuat.setFromAxisAngle(_dogUp, tipped.spinYaw * sinA);
    tipped.group.quaternion
      .copy(_dogTiltQuat)
      .multiply(_dogSpinQuat)
      .multiply(tipped.origQuat);

    if (tipped.contactShadow) {
      tipped.contactShadow.visible = a < 0.04 && extraLiftY < 0.02;
    }
  }

  private updateWildDog(dt: number): boolean {
    if (this.wildDogPhase === 'idle' || !this.wildDog) return false;

    const stepTippedPiecesFall = (stepDt: number) => {
      for (const tipped of this.wildDogTippedPieces.values()) {
        // Gravity-accelerated topple pivoting over the piece's outer rim with realistic bounce
        if (tipped.fallAngle < tipped.targetFallAngle || Math.abs(tipped.fallVel) > 0.25) {
          tipped.fallVel += 22.0 * stepDt;
          tipped.fallAngle += tipped.fallVel * stepDt;
          if (tipped.fallAngle >= tipped.targetFallAngle) {
            tipped.fallAngle = tipped.targetFallAngle;
            if (tipped.bounces < 2 && tipped.fallVel > 1.4) {
              tipped.fallVel = -tipped.fallVel * 0.32;
              tipped.bounces++;
            } else {
              tipped.fallVel = 0;
            }
          }
        }

        // Smooth horizontal slide/nudge from puppy impact (on top of natural rim-roll offset)
        tipped.nudgeCurrent = THREE.MathUtils.damp(
          tipped.nudgeCurrent,
          tipped.nudgeDist,
          9.0,
          stepDt,
        );

        this.applyTippedPiecePose(tipped, tipped.fallAngle, tipped.nudgeCurrent);
      }
    };

    if (this.wildDogPhase === 'running' && this.wildDogCurve) {
      this.wildDogElapsed += dt;
      const u = Math.min(1, this.wildDogElapsed / this.wildDogDuration);

      this.wildDogCurve.getPoint(u, _dogPos);
      this.wildDogCurve.getTangent(u, _dogTan);

      // Smooth horizontal-start descent from Chess Angel's elevated arms onto the chessboard
      let jumpArcY = 0;
      if (u < 0.27) {
        const leapT = u / 0.27;
        // Zero vertical slope at u = 0 keeps Udo gliding horizontally out of the video before landing softly
        jumpArcY = this.wildDogLaunchLiftY * 0.5 * (1 + Math.cos(Math.PI * leapT));
        const liveScale = THREE.MathUtils.lerp(
          this.wildDogLaunchScale,
          this.wildDogScale,
          THREE.MathUtils.smoothstep(leapT, 0, 1),
        );
        this.wildDog.root.scale.setScalar(liveScale);
      } else {
        this.wildDog.root.scale.setScalar(this.wildDogScale);
      }
      _dogPos.y = BOARD_TOP_Y + jumpArcY;

      this.wildDog.root.position.copy(_dogPos);

      // Hold Udo horizontally aligned with the video exit at launch, then smoothly steer along the board curve
      const curveYaw = Math.atan2(_dogTan.x, _dogTan.z);
      let launchToCurveDelta = curveYaw - this.wildDogLaunchYaw;
      while (launchToCurveDelta > Math.PI) launchToCurveDelta -= Math.PI * 2;
      while (launchToCurveDelta < -Math.PI) launchToCurveDelta += Math.PI * 2;
      const steerBlend = THREE.MathUtils.smoothstep(u, 0.05, 0.2);
      const targetYaw = this.wildDogLaunchYaw + launchToCurveDelta * steerBlend;

      let deltaYaw = targetYaw - this.wildDog.root.rotation.y;
      while (deltaYaw > Math.PI) deltaYaw -= Math.PI * 2;
      while (deltaYaw < -Math.PI) deltaYaw += Math.PI * 2;
      this.wildDog.root.rotation.y += deltaYaw * Math.min(1, dt * 9.5);

      // Stereo-panned barks synced to Udo's snapping jaw using the user's real MP3 dog bark
      this.wildDogBarkEnv = Math.max(0, this.wildDogBarkEnv - dt * 4.6);
      if (!this.wildDogSoundMuted && u < 0.96) {
        _dogProj.copy(_dogPos).project(this.camera);
        soundEngine.updateWildDogBarkLoopPan(THREE.MathUtils.clamp(_dogProj.x, -0.92, 0.92));
      }
      if (this.wildDogElapsed >= this.wildDogNextBarkAt && u < 0.95) {
        this.wildDogBarkEnv = 1.0;
        this.wildDogNextBarkAt = this.wildDogElapsed + 0.3 + Math.random() * 0.17;
      }

      this.wildDog.update(
        dt,
        this.wildDogElapsed,
        _dogPos,
        BOARD_TOP_Y,
        this.wildDogBarkEnv,
        u > 0.18 && u < 0.88,
        this.camera.quaternion,
        _dogTan,
      );

      // Detect collision with chess pieces scaled to Udo's body footprint and tip over every piece he touches
      const touchClearanceY = 0.88 * Math.max(1, this.wildDogScale * 0.72);
      if (jumpArcY < touchClearanceY) {
        const hitRadius = THREE.MathUtils.clamp(0.68 + this.wildDogScale * 0.36, 0.98, 1.85);
        const hitRadiusSq = hitRadius * hitRadius;
        const nowMs = performance.now();
        for (const entry of this.pieceMap.values()) {
          if (this.wildDogTippedPieces.has(entry.group)) continue;
          const dx = entry.group.position.x - _dogPos.x;
          const dz = entry.group.position.z - _dogPos.z;
          const dSq = dx * dx + dz * dz;
          if (dSq > hitRadiusSq) continue;

          // Combine outward radial knock + puppy forward momentum for natural tip direction
          _dogPush.set(dx + _dogTan.x * 0.62, 0, dz + _dogTan.z * 0.62);
          if (_dogPush.lengthSq() < 0.0001) {
            _dogPush.set(_dogTan.x, 0, _dogTan.z);
          }
          _dogPush.normalize();

          // Rotation axis perpendicular to pushDir on the horizontal board plane
          _dogAxis.crossVectors(_dogUp, _dogPush).normalize();
          if (_dogAxis.lengthSq() < 0.0001) _dogAxis.set(1, 0, 0);

          const dims = PIECE_TIP_DIMENSIONS[entry.type];
          // Exact resting side-lay angle where both the base rim and upper head/crown touch the board
          const restAngle =
            Math.PI / 2 + Math.atan2(dims.baseRadius - dims.headRadius, dims.headHeight);
          const contactShadow =
            entry.group.children.find((c) => c.userData?.isContactShadow === true) ?? null;

          this.wildDogTippedPieces.set(entry.group, {
            group: entry.group,
            contactShadow,
            baseRadius: dims.baseRadius,
            lipHeight: dims.lipHeight,
            headRadius: dims.headRadius,
            headHeight: dims.headHeight,
            origPos: entry.group.position.clone(),
            origQuat: entry.group.quaternion.clone(),
            fallAxis: _dogAxis.clone(),
            pushDir: _dogPush.clone(),
            fallAngle: 0.04,
            targetFallAngle: restAngle,
            fallVel: 3.4 + Math.random() * 2.4,
            nudgeDist: 0.08 + Math.random() * 0.12,
            nudgeCurrent: 0,
            spinYaw: (Math.random() - 0.5) * 0.5,
            bounces: 0,
            recoverDelay: Math.random() * 0.28,
            recoverStartAngle: restAngle,
            recoverStartNudge: 0,
          });

          if (!this.wildDogSoundMuted && nowMs - this.wildDogLastToppleAudioMs > 52) {
            this.wildDogLastToppleAudioMs = nowMs;
            _dogProj.copy(entry.group.position).project(this.camera);
            soundEngine.playPieceTopple(THREE.MathUtils.clamp(_dogProj.x, -0.88, 0.88));
          }
        }
      }

      stepTippedPiecesFall(dt);

      if (u >= 1) {
        soundEngine.stopWildDogBarkLoop();
        this.wildDog.root.visible = false;
        this.wildDogPhase = this.wildDogTippedPieces.size > 0 ? 'hold' : 'idle';
        this.wildDogPhaseTimer = 0;
        if (this.wildDogPhase === 'idle') {
          this.wildDog.resetDust();
        }
      }
      return true;
    }

    if (this.wildDogPhase === 'hold') {
      this.wildDogPhaseTimer += dt;
      // Keep fading remaining paw puffs while tipped pieces finish settling
      this.wildDog.update(
        dt,
        this.wildDogElapsed + this.wildDogPhaseTimer,
        _dogPos,
        BOARD_TOP_Y,
        0,
        false,
        this.camera.quaternion,
        _dogTan,
      );
      stepTippedPiecesFall(dt);

      if (this.wildDogPhaseTimer >= 1.65) {
        this.wildDogPhase = 'recovering';
        this.wildDogPhaseTimer = 0;
        for (const tipped of this.wildDogTippedPieces.values()) {
          tipped.recoverStartAngle = tipped.fallAngle;
          tipped.recoverStartNudge = tipped.nudgeCurrent;
        }
        if (!this.wildDogSoundMuted) {
          soundEngine.playMove();
        }
      }
      return true;
    }

    if (this.wildDogPhase === 'recovering') {
      this.wildDogPhaseTimer += dt;
      const recoverDur = 0.68;
      let anyStillRecovering = false;

      for (const tipped of this.wildDogTippedPieces.values()) {
        const localT = Math.max(0, (this.wildDogPhaseTimer - tipped.recoverDelay) / recoverDur);
        if (localT < 1) {
          anyStillRecovering = true;
          // Smoothly unroll back upright over the outer rim with a playful little hop (zero board clipping!)
          const eased = 1 - Math.pow(1 - localT, 3);
          const curAngle = tipped.recoverStartAngle * (1 - eased);
          const curNudge = tipped.recoverStartNudge * (1 - eased);
          const hopY = Math.sin(localT * Math.PI) * 0.16;
          this.applyTippedPiecePose(tipped, curAngle, curNudge, hopY);
        } else {
          tipped.group.position.copy(tipped.origPos);
          tipped.group.quaternion.copy(tipped.origQuat);
          if (tipped.contactShadow) tipped.contactShadow.visible = true;
        }
      }

      if (!anyStillRecovering) {
        this.stopWildDogRun(true);
        return false;
      }
      return true;
    }

    return false;
  }

  /**
   * Launches the 3D Mini Hamsters Chase: a dark grey Russian mini hamster (with a crisp black
   * dorsal stripe down its back) and a white mini hamster (with pink nose and pink claws)
   * racing wildly in a figure-8 chase across the chessboard, swapping the lead halfway through,
   * squeaking playfully in stereo, and dashing off the left edge until out of view.
   */
  public triggerHamsterChase(soundEnabled = true): void {
    if (this.webglUnavailable || !this.hamsterGrey || !this.hamsterWhite) return;
    if (this.wildDogPhase !== 'idle') {
      this.stopWildDogRun(true);
    }
    this.stopHamsterChase();
    this.hamsterSoundMuted = !soundEnabled;

    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    if (canvasRect.width <= 0 || canvasRect.height <= 0) return;

    const raycastToBoard = (clientX: number, clientY: number, fallback: THREE.Vector3): THREE.Vector3 => {
      _rayMouse.x = ((clientX - canvasRect.left) / canvasRect.width) * 2 - 1;
      _rayMouse.y = -((clientY - canvasRect.top) / canvasRect.height) * 2 + 1;
      _dogRaycaster.setFromCamera(_rayMouse, this.camera);
      const hit = new THREE.Vector3();
      if (_dogRaycaster.ray.intersectPlane(_dogPlane, hit) && hit.length() < 34) {
        return hit;
      }
      return fallback.clone();
    };

    const entryWorld = raycastToBoard(
      canvasRect.left + canvasRect.width * 0.84,
      canvasRect.top + canvasRect.height * 0.48,
      new THREE.Vector3(4.6, BOARD_TOP_Y, -1.2),
    );
    // Clamp entry close to the right rim of the board so both hamsters appear immediately in view
    entryWorld.x = THREE.MathUtils.clamp(entryWorld.x, -5.2, 5.2);
    entryWorld.z = THREE.MathUtils.clamp(entryWorld.z, -2.4, 2.4);

    const exitWorld = raycastToBoard(
      canvasRect.left - Math.max(120, canvasRect.width * 0.12),
      canvasRect.top + canvasRect.height * 0.56,
      new THREE.Vector3(-8.8, BOARD_TOP_Y, 1.2),
    );

    // Wild sweeping figure-8 chase weaving across the open central corridors & around chess pieces
    // Kept naturally inside the open ranks (z ∈ [-1.55, 1.55]) so hamsters weave cleanly without fighting pawn walls
    const flip = Math.random() > 0.5 ? 1 : -1;
    const rawPts: THREE.Vector3[] = [
      entryWorld,
      new THREE.Vector3(3.2, BOARD_TOP_Y, -1.05 * flip),
      new THREE.Vector3(1.15, BOARD_TOP_Y, -1.52 * flip),
      new THREE.Vector3(-1.65, BOARD_TOP_Y, -0.95 * flip),
      new THREE.Vector3(-2.85, BOARD_TOP_Y, 1.05 * flip),
      new THREE.Vector3(-0.25, BOARD_TOP_Y, 1.52 * flip),
      new THREE.Vector3(2.25, BOARD_TOP_Y, 0.72 * flip),
      new THREE.Vector3(0.3, BOARD_TOP_Y, -1.1 * flip),
      new THREE.Vector3(-2.45, BOARD_TOP_Y, -0.25 * flip),
      new THREE.Vector3().lerpVectors(new THREE.Vector3(-4.0, BOARD_TOP_Y, 0.35 * flip), exitWorld, 0.45),
      exitWorld,
    ];
    for (const p of rawPts) p.y = BOARD_TOP_Y;

    // Collect live chess piece obstacles so the chase centerline weaves smoothly around occupied squares
    const pieceObstacles: Array<{ x: number; z: number; clearR: number }> = [];
    for (const entry of this.pieceMap.values()) {
      const dims = PIECE_TIP_DIMENSIONS[entry.type];
      pieceObstacles.push({
        x: entry.group.position.x,
        z: entry.group.position.z,
        clearR: dims.baseRadius + 0.44,
      });
    }

    // Resample into evenly spaced steering waypoints and relax them laterally around piece bases
    // while enforcing smooth chord angles so CatmullRomCurve3 never forms hairpin loops or offset cusps.
    const baseCurve = new THREE.CatmullRomCurve3(rawPts, false, 'centripetal', 0.5);
    const sampleCount = 24;
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= sampleCount; i++) {
      const p = baseCurve.getPoint(i / sampleCount);
      p.y = BOARD_TOP_Y;
      pts.push(p);
    }

    if (pieceObstacles.length > 0) {
      const minClearanceAt = (x: number, z: number): number => {
        let worst = Infinity;
        for (const obs of pieceObstacles) {
          const margin = Math.hypot(x - obs.x, z - obs.z) - obs.clearR;
          if (margin < worst) worst = margin;
        }
        return worst;
      };

      // Lateral-only obstacle push + Laplacian fairing so waypoints never jump backward along the path
      for (let iter = 0; iter < 10; iter++) {
        for (let i = 1; i < pts.length - 1; i++) {
          const prev = pts[i - 1];
          const next = pts[i + 1];
          let segX = next.x - prev.x;
          let segZ = next.z - prev.z;
          const segLen = Math.hypot(segX, segZ) || 1;
          segX /= segLen;
          segZ /= segLen;
          const perpX = -segZ;
          const perpZ = segX;

          let sumLat = 0;
          let hits = 0;
          for (const obs of pieceObstacles) {
            const dx = pts[i].x - obs.x;
            const dz = pts[i].z - obs.z;
            const dist = Math.hypot(dx, dz);
            if (dist < obs.clearR) {
              const overlap = obs.clearR - dist;
              const latSign =
                dist > 0.001
                  ? dx * perpX + dz * perpZ >= 0
                    ? 1
                    : -1
                  : i % 2 === 0
                    ? 1
                    : -1;
              sumLat += latSign * overlap * 0.65;
              hits++;
            }
          }
          if (hits > 0) {
            const step = THREE.MathUtils.clamp(sumLat / Math.sqrt(hits), -0.24, 0.24);
            pts[i].x = THREE.MathUtils.clamp(pts[i].x + perpX * step, -4.55, 4.55);
            pts[i].z = THREE.MathUtils.clamp(pts[i].z + perpZ * step, -4.45, 4.45);
          }
        }

        // Smooth interior waypoints every iteration so curvature stays gentle and continuous
        for (let i = 1; i < pts.length - 1; i++) {
          const prev = pts[i - 1];
          const next = pts[i + 1];
          pts[i].x = pts[i].x * 0.68 + (prev.x + next.x) * 0.16;
          pts[i].z = pts[i].z * 0.68 + (prev.z + next.z) * 0.16;
        }
      }

      // Gentle lateral corridor nudge (strictly perpendicular to travel) if a waypoint still grazes a piece center,
      // followed by final fairing so no sharp kink can ever enter the spline.
      for (let i = 2; i < pts.length - 2; i++) {
        if (minClearanceAt(pts[i].x, pts[i].z) < -0.06) {
          let segX = pts[i + 1].x - pts[i - 1].x;
          let segZ = pts[i + 1].z - pts[i - 1].z;
          const segLen = Math.hypot(segX, segZ) || 1;
          segX /= segLen;
          segZ /= segLen;
          const perpX = -segZ;
          const perpZ = segX;
          let bestX = pts[i].x;
          let bestZ = pts[i].z;
          let bestMargin = minClearanceAt(bestX, bestZ);
          for (const latOff of [-0.45, 0.45, -0.82, 0.82]) {
            const cx = THREE.MathUtils.clamp(pts[i].x + perpX * latOff, -4.55, 4.55);
            const cz = THREE.MathUtils.clamp(pts[i].z + perpZ * latOff, -4.45, 4.45);
            const m = minClearanceAt(cx, cz);
            if (m > bestMargin) {
              bestMargin = m;
              bestX = cx;
              bestZ = cz;
            }
          }
          pts[i].x = bestX;
          pts[i].z = bestZ;
        }
      }
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 1; i < pts.length - 1; i++) {
          pts[i].x = pts[i].x * 0.64 + (pts[i - 1].x + pts[i + 1].x) * 0.18;
          pts[i].z = pts[i].z * 0.64 + (pts[i - 1].z + pts[i + 1].z) * 0.18;
        }
      }
    }

    this.hamsterCurve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.5);

    this.hamsterActive = true;
    this.hamsterElapsed = 0;
    this.hamsterDuration = 7.4;
    this.hamsterNextSqueakAt = 0.12;
    this.hamsterSqueakEnvWhite = 0;
    this.hamsterSqueakEnvGrey = 0;
    this.hamsterWhiteInit = false;
    this.hamsterGreyInit = false;
    this.hamsterWhiteVaultY = 0;
    this.hamsterGreyVaultY = 0;
    this.hamsterWhiteLaneScale = 1;
    this.hamsterGreyLaneScale = 1;

    // Plan the third scared tiny brownish hamster's dead-straight edge-to-edge screen dash:
    // choose the horizontal screen lane with maximum clearance from all chess pieces on the board.
    const edgeMarginPx = Math.max(130, canvasRect.width * 0.13);
    const brownLeftToRight = Math.random() < 0.3;
    let bestStart = raycastToBoard(
      canvasRect.right + edgeMarginPx,
      canvasRect.top + canvasRect.height * 0.5,
      new THREE.Vector3(9.4, BOARD_TOP_Y, 0),
    );
    let bestEnd = raycastToBoard(
      canvasRect.left - edgeMarginPx,
      canvasRect.top + canvasRect.height * 0.5,
      new THREE.Vector3(-9.4, BOARD_TOP_Y, 0),
    );
    let bestLineClearance = -Infinity;

    for (let laneIdx = 0; laneIdx < 9; laneIdx++) {
      const yFrac = 0.36 + (laneIdx / 8) * 0.28;
      const screenY = canvasRect.top + canvasRect.height * yFrac;
      const rightPt = raycastToBoard(
        canvasRect.right + edgeMarginPx,
        screenY,
        new THREE.Vector3(9.4, BOARD_TOP_Y, (yFrac - 0.5) * 6),
      );
      const leftPt = raycastToBoard(
        canvasRect.left - edgeMarginPx,
        screenY,
        new THREE.Vector3(-9.4, BOARD_TOP_Y, (yFrac - 0.5) * 6),
      );
      rightPt.y = BOARD_TOP_Y;
      leftPt.y = BOARD_TOP_Y;

      const sPt = brownLeftToRight ? leftPt : rightPt;
      const ePt = brownLeftToRight ? rightPt : leftPt;
      const segDx = ePt.x - sPt.x;
      const segDz = ePt.z - sPt.z;
      const segLenSq = segDx * segDx + segDz * segDz || 1;

      let minMargin = Infinity;
      for (const entry of this.pieceMap.values()) {
        const dims = PIECE_TIP_DIMENSIONS[entry.type];
        const px = entry.group.position.x;
        const pz = entry.group.position.z;
        const tProj = THREE.MathUtils.clamp(((px - sPt.x) * segDx + (pz - sPt.z) * segDz) / segLenSq, 0, 1);
        const cx = sPt.x + segDx * tProj;
        const cz = sPt.z + segDz * tProj;
        const margin = Math.hypot(px - cx, pz - cz) - (dims.baseRadius + 0.36);
        if (margin < minMargin) minMargin = margin;
      }

      // Slight preference for central lanes when clearances tie
      const centerBonus = (1 - Math.abs(yFrac - 0.5) * 2) * 0.08;
      const score = minMargin + centerBonus;
      if (score > bestLineClearance) {
        bestLineClearance = score;
        bestStart = sPt;
        bestEnd = ePt;
      }
    }

    bestStart.y = BOARD_TOP_Y;
    bestEnd.y = BOARD_TOP_Y;
    this.hamsterBrownStart.copy(bestStart);
    this.hamsterBrownEnd.copy(bestEnd);

    // Pick a clean midpoint in the middle of the board (clear of any piece base) where the
    // third rapid hamster brakes, rears upright onto his back legs to watch the viewer for ~1s,
    // and then rockets onward!
    const laneDx = bestEnd.x - bestStart.x;
    const laneDz = bestEnd.z - bestStart.z;
    const laneLen = Math.hypot(laneDx, laneDz) || 1;
    const perpX = -laneDz / laneLen;
    const perpZ = laneDx / laneLen;
    const bestMid = new THREE.Vector3().lerpVectors(bestStart, bestEnd, 0.5);
    bestMid.y = BOARD_TOP_Y;
    let bestMidScore = -Infinity;
    const tCandidates = [0.5, 0.47, 0.53, 0.44, 0.56, 0.41, 0.59, 0.38, 0.62];
    const perpCandidates = [0, -0.26, 0.26, -0.52, 0.52, -0.78, 0.78];

    for (const tc of tCandidates) {
      for (const pc of perpCandidates) {
        const mx = bestStart.x + laneDx * tc + perpX * pc;
        const mz = bestStart.z + laneDz * tc + perpZ * pc;
        if (Math.abs(mx) > 2.8 || Math.abs(mz) > 2.8) continue;

        let minClear = 1.4;
        for (const entry of this.pieceMap.values()) {
          const dims = PIECE_TIP_DIMENSIONS[entry.type];
          const clear =
            Math.hypot(mx - entry.group.position.x, mz - entry.group.position.z) -
            (dims.baseRadius + 0.36);
          if (clear < minClear) minClear = clear;
        }
        const devPenalty = Math.abs(tc - 0.5) * 1.4 + Math.abs(pc) * 0.45 + Math.hypot(mx, mz) * 0.08;
        const score = Math.min(minClear, 0.24) * 5.0 - devPenalty;
        if (score > bestMidScore) {
          bestMidScore = score;
          bestMid.set(mx, BOARD_TOP_Y, mz);
        }
      }
    }

    this.hamsterBrownMid.copy(bestMid);
    this.hamsterBrownYawLeg1 = Math.atan2(bestMid.x - bestStart.x, bestMid.z - bestStart.z);
    this.hamsterBrownYawLeg2 = Math.atan2(bestEnd.x - bestMid.x, bestEnd.z - bestMid.z);
    this.hamsterBrownYaw = this.hamsterBrownYawLeg1;
    // Launch right as the first two hamsters exit: 0.36s fast sprint to mid-board +
    // 1.20s upright hind-leg viewer gaze (~1s hold) + 0.36s fast sprint off-screen = 1.92s total
    this.hamsterBrownStartAt = this.hamsterDuration * 0.9;
    this.hamsterBrownDuration = 1.92;
    this.hamsterBrownVaultY = 0;

    this.hamsterGrey.resetDust();
    this.hamsterWhite.resetDust();
    this.hamsterGrey.root.position.copy(entryWorld);
    this.hamsterWhite.root.position.copy(entryWorld);
    // Keep hidden until updateHamsterChase places them on separated lanes so frame 0 never overlaps
    this.hamsterGrey.root.visible = false;
    this.hamsterWhite.root.visible = false;
    if (this.hamsterBrown) {
      this.hamsterBrown.resetDust();
      this.hamsterBrown.root.position.copy(bestStart);
      this.hamsterBrown.root.rotation.y = this.hamsterBrownYaw;
      this.hamsterBrown.root.visible = false;
    }
    this.requestRender();
  }

  public stopHamsterChase(): void {
    if (this.hamsterWobbles.size > 0) {
      for (const wob of this.hamsterWobbles.values()) {
        wob.group.position.copy(wob.origPos);
        wob.group.quaternion.copy(wob.origQuat);
      }
      this.hamsterWobbles.clear();
    }
    this.hamsterActive = false;
    this.hamsterCurve = null;
    this.hamsterElapsed = 0;
    this.hamsterSqueakEnvWhite = 0;
    this.hamsterSqueakEnvGrey = 0;
    this.hamsterWhiteInit = false;
    this.hamsterGreyInit = false;
    this.hamsterWhiteVaultY = 0;
    this.hamsterGreyVaultY = 0;
    this.hamsterWhiteLaneScale = 1;
    this.hamsterGreyLaneScale = 1;
    this.hamsterBrownVaultY = 0;
    if (this.hamsterGrey) {
      this.hamsterGrey.root.visible = false;
      this.hamsterGrey.resetDust();
    }
    if (this.hamsterWhite) {
      this.hamsterWhite.root.visible = false;
      this.hamsterWhite.resetDust();
    }
    if (this.hamsterBrown) {
      this.hamsterBrown.root.visible = false;
      this.hamsterBrown.resetDust();
    }
  }

  /**
   * Projects a hamster's oriented 3-sphere body hull (rump, mid-torso, head/nose) cleanly outside
   * every chess piece's base radius using damped simultaneous Jacobi accumulation so adjacent pieces
   * never cause frame-to-frame ping-pong oscillation or sudden backward ejection kicks.
   * Returns any residual vertical vault height needed only if a custom board is 100% packed wall-to-wall.
   */
  private resolveHamsterPieceCollisions(
    pos: THREE.Vector3,
    yaw: number,
    softMode: boolean,
    biasFromX: number,
    biasFromZ: number,
    bodyLengthMult = 1.0,
  ): number {
    const fwdX = Math.sin(yaw);
    const fwdZ = Math.cos(yaw);
    const extraPad = softMode ? 0.11 : 0.0;

    let sumPushX = 0;
    let sumPushZ = 0;
    let hitCount = 0;

    for (const entry of this.pieceMap.values()) {
      const dims = PIECE_TIP_DIMENSIONS[entry.type];
      const pieceR = dims.baseRadius + HAMSTER_PIECE_CLEARANCE_PAD + extraPad;
      const px = entry.group.position.x;
      const pz = entry.group.position.z;

      // Fast broadphase check before testing the 3 oriented hull spheres
      const broadDx = pos.x - px;
      const broadDz = pos.z - pz;
      const maxReach = pieceR + 0.72 * bodyLengthMult;
      if (broadDx * broadDx + broadDz * broadDz >= maxReach * maxReach) continue;

      let bestOverlap = 0;
      let bestNx = 0;
      let bestNz = 0;

      for (let s = 0; s < HAMSTER_HULL_SPHERES.length; s++) {
        const sph = HAMSTER_HULL_SPHERES[s];
        const zOff = sph.zOffset * bodyLengthMult;
        const sx = pos.x + fwdX * zOff;
        const sz = pos.z + fwdZ * zOff;
        let dx = sx - px;
        let dz = sz - pz;
        const minDist = pieceR + sph.radius;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          let dist = Math.sqrt(distSq);
          if (dist < 0.0005) {
            dx = biasFromX - px;
            dz = biasFromZ - pz;
            dist = Math.hypot(dx, dz);
            if (dist < 0.0005) {
              dx = -fwdZ;
              dz = fwdX;
              dist = Math.hypot(dx, dz) || 1;
            }
          }
          const overlap = minDist - dist;
          if (overlap > bestOverlap) {
            bestOverlap = overlap;
            bestNx = dx / dist;
            bestNz = dz / dist;
          }
        }
      }

      if (bestOverlap > 0) {
        const pushScale = softMode ? 0.52 : 0.78;
        sumPushX += bestNx * bestOverlap * pushScale;
        sumPushZ += bestNz * bestOverlap * pushScale;
        hitCount++;
      }
    }

    if (hitCount > 0) {
      // Average/damp simultaneous multi-piece pushes and cap single-iteration jump so no ping-pong can occur
      const blend = hitCount > 1 ? 1 / Math.sqrt(hitCount) : 1;
      let px = sumPushX * blend;
      let pz = sumPushZ * blend;
      const pushLen = Math.hypot(px, pz);
      const maxStep = softMode ? 0.14 : 0.16;
      if (pushLen > maxStep) {
        const k = maxStep / pushLen;
        px *= k;
        pz *= k;
      }
      pos.x += px;
      pos.z += pz;
    }

    return 0;
  }

  /**
   * Resolves smooth oriented 3-sphere-vs-3-sphere separation between the white (1.18x hull length)
   * and grey (1.0x hull length) hamsters without over-pushing either hamster into nearby piece ranks.
   */
  private resolveHamsterPairHullCollisions(
    posA: THREE.Vector3,
    yawA: number,
    posB: THREE.Vector3,
    yawB: number,
    fallbackTanA: THREE.Vector3,
  ): void {
    const fwdAX = Math.sin(yawA);
    const fwdAZ = Math.cos(yawA);
    const fwdBX = Math.sin(yawB);
    const fwdBZ = Math.cos(yawB);
    const pairPad = 0.03;

    // Gentle center cushion in open space so overtakes feel natural without shoving wide into pawn walls
    {
      const SOFT_CUSHION_SEP = 0.96;
      const MIN_CENTER_SEP = 0.68;
      let dx = posA.x - posB.x;
      let dz = posA.z - posB.z;
      const distSq = dx * dx + dz * dz;
      if (distSq < SOFT_CUSHION_SEP * SOFT_CUSHION_SEP) {
        let dist = Math.sqrt(distSq);
        if (dist < 0.0001) {
          dx = -fallbackTanA.z;
          dz = fallbackTanA.x;
          dist = Math.hypot(dx, dz) || 1;
        }
        const norm = dist / SOFT_CUSHION_SEP;
        const targetDist = MIN_CENTER_SEP + (SOFT_CUSHION_SEP - MIN_CENTER_SEP) * (norm * norm);
        if (targetDist > dist) {
          const push = Math.min(0.08, (targetDist - dist) * 0.38);
          const nx = dx / dist;
          const nz = dz / dist;
          posA.x += nx * push;
          posA.z += nz * push;
          posB.x -= nx * push;
          posB.z -= nz * push;
        }
      }
    }

    // Simultaneous damped 3x3 oriented sphere-vs-sphere separation (posA = 1.18x longer white hamster)
    let sumX = 0;
    let sumZ = 0;
    let pairHits = 0;
    for (let i = 0; i < HAMSTER_HULL_SPHERES.length; i++) {
      const sA = HAMSTER_HULL_SPHERES[i];
      const ax = posA.x + fwdAX * (sA.zOffset * 1.18);
      const az = posA.z + fwdAZ * (sA.zOffset * 1.18);
      for (let j = 0; j < HAMSTER_HULL_SPHERES.length; j++) {
        const sB = HAMSTER_HULL_SPHERES[j];
        const bx = posB.x + fwdBX * sB.zOffset;
        const bz = posB.z + fwdBZ * sB.zOffset;
        let dx = ax - bx;
        let dz = az - bz;
        const minDist = sA.radius + sB.radius + pairPad;
        const distSq = dx * dx + dz * dz;
        if (distSq < minDist * minDist) {
          let dist = Math.sqrt(distSq);
          if (dist < 0.0005) {
            dx = -fallbackTanA.z;
            dz = fallbackTanA.x;
            dist = Math.hypot(dx, dz) || 1;
          }
          const push = (minDist - dist) * 0.45;
          sumX += (dx / dist) * push;
          sumZ += (dz / dist) * push;
          pairHits++;
        }
      }
    }
    if (pairHits > 0) {
      const inv = 1 / pairHits;
      let px = sumX * inv;
      let pz = sumZ * inv;
      const pLen = Math.hypot(px, pz);
      if (pLen > 0.1) {
        px *= 0.1 / pLen;
        pz *= 0.1 / pLen;
      }
      posA.x += px;
      posA.z += pz;
      posB.x -= px;
      posB.z -= pz;
    }
  }

  private updateHamsterChase(dt: number): boolean {
    if (!this.hamsterActive || !this.hamsterCurve || !this.hamsterGrey || !this.hamsterWhite) {
      return false;
    }

    const safeDt = Math.min(0.05, Math.max(0.001, dt));
    this.hamsterElapsed += dt;
    // Slight start offset so the white hamster enters immediately on frame 1 while the grey hamster
    // follows cleanly behind, with cosine lead-swaps keeping generous spacing at entry, mid-chase, and exit.
    const baseU = this.hamsterElapsed / this.hamsterDuration - 0.056;

    // Smooth lead-swap wave: white leads first, grey sweeps wide to overtake mid-board,
    // then white darts back ahead on the opposite lane so they never cross through each other.
    const swapWave = Math.cos(baseU * Math.PI * 1.85) * 0.054;
    const whiteU = baseU + 0.009 + swapWave;
    const greyU = baseU - 0.009 - swapWave;

    const whiteVisible = whiteU > 0.002 && whiteU < 0.998;
    const greyVisible = greyU > 0.002 && greyU < 0.998;

    // Widen their opposing lateral lanes smoothly whenever they pull alongside for an overtake
    const uGap = Math.abs(whiteU - greyU);
    const overtakeFactor = Math.exp(-Math.pow(uGap / 0.068, 2));

    const continuousLaneClearance = (baseX: number, baseZ: number, sideX: number, sideZ: number, offset: number): number => {
      const targetX = baseX + sideX * offset;
      const targetZ = baseZ + sideZ * offset;
      let minClearRatio = 1.0;
      for (const entry of this.pieceMap.values()) {
        const innerR = PIECE_TIP_DIMENSIONS[entry.type].baseRadius + HAMSTER_PIECE_CLEARANCE_PAD + 0.24;
        const outerR = innerR + 0.34;
        const dist = Math.hypot(targetX - entry.group.position.x, targetZ - entry.group.position.z);
        if (dist < outerR) {
          const ratio = THREE.MathUtils.clamp((dist - innerR) / (outerR - innerR), 0, 1);
          if (ratio < minClearRatio) minClearRatio = ratio;
        }
      }
      return minClearRatio;
    };

    const laneSmoothAlpha = 1 - Math.exp(-safeDt * 11);

    const computeRawTarget = (
      u: number,
      visible: boolean,
      posOut: THREE.Vector3,
      tanOut: THREE.Vector3,
      laneSign: 1 | -1,
      lateralPhase: number,
      isWhiteHamster: boolean,
    ): number => {
      if (!visible) return 0;
      this.hamsterCurve!.getPoint(u, posOut);
      // Smoothed chord tangent prevents parallel-offset evolute cusps on figure-8 turns
      const uPrev = Math.max(0, u - 0.022);
      const uNext = Math.min(1, u + 0.022);
      this.hamsterCurve!.getPoint(uNext, tanOut);
      this.hamsterCurve!.getPoint(uPrev, _tmpVec);
      tanOut.sub(_tmpVec);
      tanOut.y = 0;
      if (tanOut.lengthSq() > 0.00001) {
        tanOut.normalize();
      } else {
        this.hamsterCurve!.getTangent(u, tanOut);
      }

      // Continuous, exponentially smoothed lateral lane: fans out in open corridors, narrows without discrete jumps near pieces
      _hamSide.set(-tanOut.z, 0, tanOut.x);
      if (_hamSide.lengthSq() > 0.0001) _hamSide.normalize();
      const desiredOffset =
        laneSign * (0.32 + overtakeFactor * 0.34) +
        Math.sin(this.hamsterElapsed * 6.4 + lateralPhase) * 0.08;

      const targetScale = continuousLaneClearance(posOut.x, posOut.z, _hamSide.x, _hamSide.z, desiredOffset);
      let appliedScale = targetScale;
      if (isWhiteHamster) {
        this.hamsterWhiteLaneScale = this.hamsterWhiteInit
          ? this.hamsterWhiteLaneScale + (targetScale - this.hamsterWhiteLaneScale) * laneSmoothAlpha
          : targetScale;
        appliedScale = this.hamsterWhiteLaneScale;
      } else {
        this.hamsterGreyLaneScale = this.hamsterGreyInit
          ? this.hamsterGreyLaneScale + (targetScale - this.hamsterGreyLaneScale) * laneSmoothAlpha
          : targetScale;
        appliedScale = this.hamsterGreyLaneScale;
      }

      posOut.x += _hamSide.x * desiredOffset * appliedScale;
      posOut.z += _hamSide.z * desiredOffset * appliedScale;

      // Tiny excited bunny-hop skips while chasing (subtle low paws-near-ground skip)
      const hopWave = Math.max(0, Math.sin(this.hamsterElapsed * 11.5 + lateralPhase));
      const hopY = Math.pow(hopWave, 5) * 0.12;
      posOut.y = BOARD_TOP_Y + hopY;
      return hopY;
    };

    const whiteHopY = computeRawTarget(whiteU, whiteVisible, _hamPosA, _hamTanA, 1, 0.0, true);
    const greyHopY = computeRawTarget(greyU, greyVisible, _hamPosB, _hamTanB, -1, Math.PI * 0.92, false);

    // 1. Predictive soft avoidance on desired curve targets (biased toward each hamster's current side)
    if (whiteVisible) {
      const curYaw = this.hamsterWhiteInit ? this.hamsterWhiteYaw : Math.atan2(_hamTanA.x, _hamTanA.z);
      const refX = this.hamsterWhiteInit ? this.hamsterWhitePos.x : _hamPosA.x;
      const refZ = this.hamsterWhiteInit ? this.hamsterWhitePos.z : _hamPosA.z;
      for (let p = 0; p < 2; p++) {
        this.resolveHamsterPieceCollisions(_hamPosA, curYaw, true, refX, refZ, 1.18);
      }
    }
    if (greyVisible) {
      const curYaw = this.hamsterGreyInit ? this.hamsterGreyYaw : Math.atan2(_hamTanB.x, _hamTanB.z);
      const refX = this.hamsterGreyInit ? this.hamsterGreyPos.x : _hamPosB.x;
      const refZ = this.hamsterGreyInit ? this.hamsterGreyPos.z : _hamPosB.z;
      for (let p = 0; p < 2; p++) {
        this.resolveHamsterPieceCollisions(_hamPosB, curYaw, true, refX, refZ, 1.0);
      }
    }

    // 2. Smoothly track persistent XZ coordinates toward steered targets so steering around pieces is fluid
    const followAlpha = 1 - Math.exp(-safeDt * 14);
    let whitePrevX = _hamPosA.x;
    let whitePrevZ = _hamPosA.z;
    if (whiteVisible) {
      if (!this.hamsterWhiteInit) {
        this.hamsterWhitePos.copy(_hamPosA);
        this.hamsterWhiteYaw = Math.atan2(_hamTanA.x, _hamTanA.z);
        this.hamsterWhiteVaultY = 0;
        this.hamsterWhiteInit = true;
        whitePrevX = this.hamsterWhitePos.x - _hamTanA.x * 0.05;
        whitePrevZ = this.hamsterWhitePos.z - _hamTanA.z * 0.05;
      } else {
        whitePrevX = this.hamsterWhitePos.x;
        whitePrevZ = this.hamsterWhitePos.z;
        this.hamsterWhitePos.x += (_hamPosA.x - this.hamsterWhitePos.x) * followAlpha;
        this.hamsterWhitePos.z += (_hamPosA.z - this.hamsterWhitePos.z) * followAlpha;
      }
      this.hamsterWhitePos.y = BOARD_TOP_Y;
    } else {
      this.hamsterWhiteInit = false;
    }

    let greyPrevX = _hamPosB.x;
    let greyPrevZ = _hamPosB.z;
    if (greyVisible) {
      if (!this.hamsterGreyInit) {
        this.hamsterGreyPos.copy(_hamPosB);
        this.hamsterGreyYaw = Math.atan2(_hamTanB.x, _hamTanB.z);
        this.hamsterGreyVaultY = 0;
        this.hamsterGreyInit = true;
        greyPrevX = this.hamsterGreyPos.x - _hamTanB.x * 0.05;
        greyPrevZ = this.hamsterGreyPos.z - _hamTanB.z * 0.05;
      } else {
        greyPrevX = this.hamsterGreyPos.x;
        greyPrevZ = this.hamsterGreyPos.z;
        this.hamsterGreyPos.x += (_hamPosB.x - this.hamsterGreyPos.x) * followAlpha;
        this.hamsterGreyPos.z += (_hamPosB.z - this.hamsterGreyPos.z) * followAlpha;
      }
      this.hamsterGreyPos.y = BOARD_TOP_Y;
    } else {
      this.hamsterGreyInit = false;
    }

    // 3. Damped joint non-penetration solver (hamster-vs-hamster AND hamster-vs-piece)
    const whiteReqVaultY = 0;
    const greyReqVaultY = 0;
    for (let iter = 0; iter < 6; iter++) {
      if (whiteVisible && greyVisible) {
        this.resolveHamsterPairHullCollisions(
          this.hamsterWhitePos,
          this.hamsterWhiteYaw,
          this.hamsterGreyPos,
          this.hamsterGreyYaw,
          _hamTanA,
        );
      }
      if (whiteVisible) {
        this.resolveHamsterPieceCollisions(
          this.hamsterWhitePos,
          this.hamsterWhiteYaw,
          false,
          whitePrevX,
          whitePrevZ,
          1.18,
        );
      }
      if (greyVisible) {
        this.resolveHamsterPieceCollisions(
          this.hamsterGreyPos,
          this.hamsterGreyYaw,
          false,
          greyPrevX,
          greyPrevZ,
          1.0,
        );
      }
    }

    // 4. Steer each hamster's physical yaw smoothly within a forward travel cone around the curve tangent
    //    (prevents collision pushback kicks from ever whipping a hamster sideways/backwards or spinning erratically)
    const updateSteeredYaw = (
      currentYaw: number,
      prevX: number,
      prevZ: number,
      pos: THREE.Vector3,
      curveTan: THREE.Vector3,
      firstFrame: boolean,
    ): number => {
      let tanX = curveTan.x;
      let tanZ = curveTan.z;
      const tanLen = Math.hypot(tanX, tanZ) || 1;
      tanX /= tanLen;
      tanZ /= tanLen;

      const mx = pos.x - prevX;
      const mz = pos.z - prevZ;
      const moveLen = Math.hypot(mx, mz);

      let dirX = tanX;
      let dirZ = tanZ;
      if (moveLen > 0.003) {
        const vx = mx / moveLen;
        const vz = mz / moveLen;
        // Project motion onto curve forward & lateral axes and clamp backward collision kicks
        const fwdDot = vx * tanX + vz * tanZ;
        const sideX = -tanZ;
        const sideZ = tanX;
        const latDot = THREE.MathUtils.clamp(vx * sideX + vz * sideZ, -0.78, 0.78);
        const safeFwd = Math.max(0.58, fwdDot);
        const velWeight = fwdDot > 0.05 ? Math.min(0.62, moveLen / (0.055 + moveLen)) : 0;
        dirX = tanX * (1 - velWeight) + (tanX * safeFwd + sideX * latDot) * velWeight;
        dirZ = tanZ * (1 - velWeight) + (tanZ * safeFwd + sideZ * latDot) * velWeight;
      }

      const targetYaw = Math.atan2(dirX, dirZ);
      if (firstFrame) return targetYaw;
      let dy = targetYaw - currentYaw;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      const dampedStep = dy * (1 - Math.exp(-safeDt * 12));
      const maxTurnStep = 8.2 * safeDt;
      return currentYaw + THREE.MathUtils.clamp(dampedStep, -maxTurnStep, maxTurnStep);
    };

    if (whiteVisible) {
      this.hamsterWhiteYaw = updateSteeredYaw(
        this.hamsterWhiteYaw,
        whitePrevX,
        whitePrevZ,
        this.hamsterWhitePos,
        _hamTanA,
        !this.hamsterWhite.root.visible,
      );
    }
    if (greyVisible) {
      this.hamsterGreyYaw = updateSteeredYaw(
        this.hamsterGreyYaw,
        greyPrevX,
        greyPrevZ,
        this.hamsterGreyPos,
        _hamTanB,
        !this.hamsterGrey.root.visible,
      );
    }

    // Smoothly damped vault height on both ascent and descent (zero 1-frame vertical teleports)
    if (whiteVisible) {
      const whiteVaultRate = whiteReqVaultY > this.hamsterWhiteVaultY ? 12 : 10;
      this.hamsterWhiteVaultY +=
        (whiteReqVaultY - this.hamsterWhiteVaultY) * (1 - Math.exp(-safeDt * whiteVaultRate));
      _hamPosA.set(
        this.hamsterWhitePos.x,
        BOARD_TOP_Y + whiteHopY + this.hamsterWhiteVaultY,
        this.hamsterWhitePos.z,
      );
    }
    if (greyVisible) {
      const greyVaultRate = greyReqVaultY > this.hamsterGreyVaultY ? 12 : 10;
      this.hamsterGreyVaultY +=
        (greyReqVaultY - this.hamsterGreyVaultY) * (1 - Math.exp(-safeDt * greyVaultRate));
      _hamPosB.set(
        this.hamsterGreyPos.x,
        BOARD_TOP_Y + greyHopY + this.hamsterGreyVaultY,
        this.hamsterGreyPos.z,
      );
    }

    // Mini hamsters run silently (like real hamsters), keeping only subtle visual whisker/jaw animation
    this.hamsterSqueakEnvWhite = 0;
    this.hamsterSqueakEnvGrey = 0;

    const commitHamster = (
      actor: MiniHamsterActor,
      u: number,
      visible: boolean,
      pos: THREE.Vector3,
      yaw: number,
      lateralPhase: number,
      squeakEnv: number,
    ) => {
      actor.root.visible = visible;
      if (!visible) return;

      actor.root.position.copy(pos);
      actor.root.rotation.set(0, yaw, 0);

      actor.update(
        dt,
        this.hamsterElapsed + lateralPhase * 0.2,
        pos,
        BOARD_TOP_Y,
        squeakEnv,
        u > 0.06 && u < 0.92,
      );
    };

    commitHamster(this.hamsterWhite, whiteU, whiteVisible, _hamPosA, this.hamsterWhiteYaw, 0.0, this.hamsterSqueakEnvWhite);
    commitHamster(this.hamsterGrey, greyU, greyVisible, _hamPosB, this.hamsterGreyYaw, Math.PI * 0.92, this.hamsterSqueakEnvGrey);

    // 6. Third rapid 0.75x brownish mini-hamster: sprints to the middle of the board,
    //    stands upright on his back legs watching the viewer for ~1 second, then rockets off-screen!
    const brownElapsed = this.hamsterElapsed - this.hamsterBrownStartAt;
    const brownU = brownElapsed / this.hamsterBrownDuration;
    const brownVisible = Boolean(this.hamsterBrown) && brownElapsed > 0.0 && brownElapsed < this.hamsterBrownDuration;
    if (this.hamsterBrown) {
      if (brownVisible) {
        const leg1Dur = 0.36;
        const holdDur = 1.20;
        const leg2Dur = Math.max(0.2, this.hamsterBrownDuration - leg1Dur - holdDur);

        const lerpAngleShortest = (fromA: number, toA: number, alpha: number): number => {
          let diff = (toA - fromA + Math.PI) % (Math.PI * 2);
          if (diff < 0) diff += Math.PI * 2;
          diff -= Math.PI;
          return fromA + diff * alpha;
        };

        let uprightStand = 0;
        let activeYaw = this.hamsterBrownYawLeg1;
        let spawnBrownDust = false;
        let scurryMult = 2.05;
        let curiousSqueak01 = 0;

        if (brownElapsed < leg1Dur) {
          const s = THREE.MathUtils.clamp(brownElapsed / leg1Dur, 0, 1);
          const sMapped = 1 - Math.pow(1 - s, 1.42);
          _hamPosC.lerpVectors(this.hamsterBrownStart, this.hamsterBrownMid, sMapped);
          activeYaw = this.hamsterBrownYawLeg1;
          uprightStand = 0;
          spawnBrownDust = s > 0.08 && s < 0.94;
        } else if (brownElapsed < leg1Dur + holdDur) {
          _hamPosC.copy(this.hamsterBrownMid);
          const hT = brownElapsed - leg1Dur;
          const riseAlpha = THREE.MathUtils.smoothstep(hT, 0.0, 0.13);
          const dropAlpha = THREE.MathUtils.smoothstep(hT, holdDur - 0.12, holdDur);
          uprightStand = riseAlpha * (1 - dropAlpha);

          const viewerYaw = Math.atan2(
            this.camera.position.x - _hamPosC.x,
            this.camera.position.z - _hamPosC.z,
          );
          if (hT < holdDur * 0.5) {
            activeYaw = lerpAngleShortest(this.hamsterBrownYawLeg1, viewerYaw, riseAlpha);
          } else {
            activeYaw = lerpAngleShortest(this.hamsterBrownYawLeg2, viewerYaw, 1 - dropAlpha);
          }
          // Subtle visual nose/jaw chatter twitch while sizing up the viewer
          curiousSqueak01 = uprightStand * Math.max(0, Math.sin(hT * 11.0)) * 0.35;
          scurryMult = 1.1;
          spawnBrownDust = false;
        } else {
          const s = THREE.MathUtils.clamp((brownElapsed - leg1Dur - holdDur) / leg2Dur, 0, 1);
          const sMapped = Math.pow(s, 1.36);
          _hamPosC.lerpVectors(this.hamsterBrownMid, this.hamsterBrownEnd, sMapped);
          activeYaw = this.hamsterBrownYawLeg2;
          uprightStand = 0;
          spawnBrownDust = s > 0.04 && s < 0.94;
        }

        this.hamsterBrownYaw = activeYaw;

        // Zero-clipping vertical vault check along the run segments (suppressed while upright on open wood)
        let brownReqVaultY = 0;
        if (uprightStand < 0.25) {
          const bFwdX = Math.sin(activeYaw);
          const bFwdZ = Math.cos(activeYaw);
          for (const entry of this.pieceMap.values()) {
            const dims = PIECE_TIP_DIMENSIONS[entry.type];
            const pieceR = dims.baseRadius + HAMSTER_PIECE_CLEARANCE_PAD * 0.6;
            const px = entry.group.position.x;
            const pz = entry.group.position.z;
            const bDx = _hamPosC.x - px;
            const bDz = _hamPosC.z - pz;
            const maxReach = pieceR + 0.62;
            if (bDx * bDx + bDz * bDz >= maxReach * maxReach) continue;

            for (let s = 0; s < HAMSTER_HULL_SPHERES.length; s++) {
              const sph = HAMSTER_HULL_SPHERES[s];
              const sx = _hamPosC.x + bFwdX * (sph.zOffset * 0.825);
              const sz = _hamPosC.z + bFwdZ * (sph.zOffset * 0.825);
              const dx = sx - px;
              const dz = sz - pz;
              const minDist = pieceR + sph.radius * 0.825;
              if (dx * dx + dz * dz < minDist * minDist) {
                const clearanceH = PIECE_FULL_HEIGHT[entry.type] + 0.12;
                if (clearanceH > brownReqVaultY) brownReqVaultY = clearanceH;
                break;
              }
            }
          }
        }
        if (brownReqVaultY > this.hamsterBrownVaultY) {
          this.hamsterBrownVaultY = brownReqVaultY;
        } else {
          this.hamsterBrownVaultY += (brownReqVaultY - this.hamsterBrownVaultY) * Math.min(1, safeDt * 18);
        }
        _hamPosC.y = BOARD_TOP_Y + this.hamsterBrownVaultY * (1 - uprightStand);

        const camHorizDist =
          Math.hypot(this.camera.position.x - _hamPosC.x, this.camera.position.z - _hamPosC.z) || 1;
        const viewerElevPitch =
          Math.atan2(Math.max(0.4, this.camera.position.y - (_hamPosC.y + 0.42)), camHorizDist) * 0.58;

        this.hamsterBrown.root.visible = true;
        this.hamsterBrown.root.position.copy(_hamPosC);
        this.hamsterBrown.root.rotation.y = activeYaw;
        this.hamsterBrown.update(
          dt,
          this.hamsterElapsed + 1.37,
          _hamPosC,
          BOARD_TOP_Y,
          curiousSqueak01,
          spawnBrownDust,
          scurryMult,
          true,
          uprightStand,
          viewerElevPitch,
        );
      } else {
        this.hamsterBrown.root.visible = false;
        // Keep fading the tiny scared dust streak smoothly right after he bolts off-screen
        if (brownElapsed >= this.hamsterBrownDuration && brownElapsed < this.hamsterBrownDuration + 0.55) {
          this.hamsterBrown.update(
            dt,
            this.hamsterElapsed + 1.37,
            this.hamsterBrownEnd,
            BOARD_TOP_Y,
            0,
            false,
            2.05,
            true,
            0,
          );
        }
      }
    }

    // Subtle adorable air-draft wobble whenever a tiny hamster skirts right past a piece base without clipping it
    if (whiteVisible || greyVisible || brownVisible) {
      for (const entry of this.pieceMap.values()) {
        if (this.hamsterWobbles.has(entry.group)) continue;
        const dims = PIECE_TIP_DIMENSIONS[entry.type];
        const brushRadius = dims.baseRadius + HAMSTER_PIECE_CLEARANCE_PAD + 0.48;
        const brushRadiusSq = brushRadius * brushRadius;

        const checkBrush = (hPos: THREE.Vector3): boolean => {
          const dx = entry.group.position.x - hPos.x;
          const dz = entry.group.position.z - hPos.z;
          if (dx * dx + dz * dz < brushRadiusSq && hPos.y < BOARD_TOP_Y + 0.45) {
            _dogPush.set(dx, 0, dz);
            if (_dogPush.lengthSq() < 0.0001) _dogPush.set(1, 0, 0);
            _dogPush.normalize();
            _dogAxis.crossVectors(_dogUp, _dogPush).normalize();
            if (_dogAxis.lengthSq() < 0.0001) _dogAxis.set(1, 0, 0);
            this.hamsterWobbles.set(entry.group, {
              group: entry.group,
              origPos: entry.group.position.clone(),
              origQuat: entry.group.quaternion.clone(),
              pushDir: _dogPush.clone(),
              axis: _dogAxis.clone(),
              baseRadius: dims.baseRadius,
              age: 0,
              duration: 0.38,
              amplitude: 0.065 + Math.random() * 0.03,
            });
            return true;
          }
          return false;
        };

        if (whiteVisible && checkBrush(_hamPosA)) continue;
        if (greyVisible && checkBrush(_hamPosB)) continue;
        if (brownVisible) checkBrush(_hamPosC);
      }
    }

    for (const [grp, wob] of Array.from(this.hamsterWobbles.entries())) {
      wob.age += dt;
      if (wob.age >= wob.duration) {
        grp.position.copy(wob.origPos);
        grp.quaternion.copy(wob.origQuat);
        this.hamsterWobbles.delete(grp);
      } else {
        const k = wob.age / wob.duration;
        const angle = Math.sin(k * Math.PI * 2.5) * wob.amplitude * (1 - k);
        const absA = Math.abs(angle);
        const signA = Math.sign(angle);
        // Pivot cleanly on the piece's outer rim edge so the base never dips into the board
        const rimShift = wob.baseRadius * (1 - Math.cos(absA)) * signA;
        grp.position.set(
          wob.origPos.x + wob.pushDir.x * rimShift,
          BOARD_TOP_Y + wob.baseRadius * Math.sin(absA),
          wob.origPos.z + wob.pushDir.z * rimShift,
        );
        _dogTiltQuat.setFromAxisAngle(wob.axis, angle);
        grp.quaternion.copy(_dogTiltQuat).multiply(wob.origQuat);
      }
    }

    if (whiteU >= 1.0 && greyU >= 1.0 && brownU >= 1.28 && this.hamsterWobbles.size === 0) {
      this.stopHamsterChase();
      return false;
    }
    return true;
  }

  private syncPieces(
    fen: string,
    movedHint: { from: string; to: string } | null,
    durationOverrideSec?: number,
    pendingPromotionStep: { from: string; to: string; color: PieceColor } | null = null,
  ): void {
    const promoKey = pendingPromotionStep
      ? `|promo:${pendingPromotionStep.from}-${pendingPromotionStep.to}:${pendingPromotionStep.color}`
      : '';
    const boardKey = fen.split(' ')[0] + promoKey;
    if (boardKey === this.lastPiecesBoardKey && !movedHint && this.pieceMap.size > 0) {
      // Board piece positions did not change (only overlays/arrows/highlights updated) —
      // keep any active puppy or mini-hamster board animations running smoothly!
      return;
    }
    this.lastPiecesBoardKey = boardKey;
    if (this.dragOriginSquare) {
      this.cancelActiveDrag(false);
    }
    if (this.wildDogPhase !== 'idle') {
      this.stopWildDogRun(true);
    }
    if (this.hamsterActive) {
      this.stopHamsterChase();
    }
    this.finalizeCaptureSweeps();
    const placement = (fen.split(' ')[0] || '8/8/8/8/8/8/8/8').split('/');
    const desired = new Map<string, { type: PieceType; color: PieceColor }>();
    const counts: Record<PieceColor, Record<PieceType, number>> = {
      w: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
      b: { p: 0, n: 0, b: 0, r: 0, q: 0, k: 0 },
    };

    for (let r = 0; r < 8; r++) {
      const rankStr = placement[r] || '';
      let c = 0;
      for (let i = 0; i < rankStr.length && c < 8; i++) {
        const ch = rankStr[i];
        if (ch >= '1' && ch <= '8') {
          c += Number(ch);
        } else {
          const lower = ch.toLowerCase();
          if (
            lower === 'p' ||
            lower === 'n' ||
            lower === 'b' ||
            lower === 'r' ||
            lower === 'q' ||
            lower === 'k'
          ) {
            const sq = `${FILES[c]}${8 - r}`;
            const t = lower as PieceType;
            const col: PieceColor = ch === lower ? 'b' : 'w';
            desired.set(sq, { type: t, color: col });
            counts[col][t]++;
          }
          c += 1;
        }
      }
    }

    // Visually place the 7th-rank pawn onto its 8th-rank destination square while awaiting promotion choice
    if (pendingPromotionStep) {
      const movingPawn = desired.get(pendingPromotionStep.from);
      if (
        movingPawn &&
        movingPawn.type === 'p' &&
        movingPawn.color === pendingPromotionStep.color
      ) {
        const capturedAtDest = desired.get(pendingPromotionStep.to);
        if (capturedAtDest && capturedAtDest.color !== pendingPromotionStep.color) {
          counts[capturedAtDest.color][capturedAtDest.type] = Math.max(
            0,
            counts[capturedAtDest.color][capturedAtDest.type] - 1,
          );
        }
        desired.delete(pendingPromotionStep.from);
        desired.set(pendingPromotionStep.to, {
          type: 'p',
          color: pendingPromotionStep.color,
        });
      }
    }

    let animatedMovedObj: THREE.Group | null = null;
    let pendingCaptureSweep: {
      victimObj: THREE.Group;
      victimType: PieceType;
      victimColor: PieceColor;
      victimStartPos: THREE.Vector3;
      attackerStartPos: THREE.Vector3;
      attackerEndPos: THREE.Vector3;
      impactDelaySec: number;
    } | null = null;

    if (movedHint) {
      const movingExisting = this.pieceMap.get(movedHint.from);
      const targetSpec = desired.get(movedHint.to);
      if (movingExisting && targetSpec && movingExisting.color === targetSpec.color) {
        // Detect standard capture at movedHint.to OR en-passant pawn capture beside movedHint.from
        let victimSquare = movedHint.to;
        let victim = this.pieceMap.get(movedHint.to);
        if (victim && victim.color === movingExisting.color) {
          victim = undefined;
        }
        if (
          !victim &&
          movingExisting.type === 'p' &&
          movedHint.from[0] !== movedHint.to[0]
        ) {
          const epSq = `${movedHint.to[0]}${movedHint.from[1]}`;
          const epCandidate = this.pieceMap.get(epSq);
          if (
            epCandidate &&
            epCandidate.color !== movingExisting.color &&
            !desired.has(epSq)
          ) {
            victim = epCandidate;
            victimSquare = epSq;
          }
        }

        const startPos = movingExisting.group.position.clone();
        const endPos = squareToWorld(movedHint.to);
        const isCapture = Boolean(victim);
        const isKnight = movingExisting.type === 'n';
        const baseDur = durationOverrideSec ?? (isCapture ? 0.28 : 0.25);
        const moveDur = isCapture
          ? isKnight
            ? baseDur * 1.32
            : baseDur * 1.18
          : isKnight
            ? baseDur * 1.2
            : baseDur;

        if (victim) {
          this.pieceGroup.remove(victim.group);
          this.pieceMap.delete(victimSquare);
          this.animations = this.animations.filter((a) => a.obj !== victim!.group);
          if (!this.powerSaveMode) {
            pendingCaptureSweep = {
              victimObj: victim.group,
              victimType: victim.type,
              victimColor: victim.color,
              victimStartPos: victim.group.position.clone(),
              attackerStartPos: startPos.clone(),
              attackerEndPos: endPos.clone(),
              impactDelaySec: moveDur * (isKnight ? 0.56 : 0.5),
            };
          }
        }

        this.pieceMap.delete(movedHint.from);
        this.animations = this.animations.filter((a) => a.obj !== movingExisting.group);

        let movedGroup: THREE.Group;
        if (movingExisting.type === targetSpec.type) {
          movedGroup = movingExisting.group;
          this.pieceMap.set(movedHint.to, movingExisting);
        } else {
          // Pawn promotion (including promotion captures): animate the promoted piece sliding in
          this.pieceGroup.remove(movingExisting.group);
          const mats = targetSpec.color === 'w' ? this.whitePieceMats : this.blackPieceMats;
          movedGroup = buildSculptedPiece(
            targetSpec.type,
            targetSpec.color,
            this.pieceGeoCache,
            mats,
            this.enableShadows,
          );
          movedGroup.position.copy(startPos);
          this.pieceGroup.add(movedGroup);
          this.pieceMap.set(movedHint.to, {
            group: movedGroup,
            type: targetSpec.type,
            color: targetSpec.color,
          });
        }

        if (this.powerSaveMode) {
          movedGroup.position.copy(endPos);
        } else {
          animatedMovedObj = movedGroup;
          let strikeLeanAxis: THREE.Vector3 | undefined;
          let strikeLeanRad: number | undefined;
          if (isCapture) {
            _captureDir.subVectors(endPos, startPos);
            _captureDir.y = 0;
            if (_captureDir.lengthSq() > 1e-5) {
              _captureDir.normalize();
              strikeLeanAxis = new THREE.Vector3().crossVectors(_captureUp, _captureDir).normalize();
              strikeLeanRad = isKnight ? 0.11 : 0.095;
            }
          }
          this.animations.push({
            obj: movedGroup,
            startPos,
            endPos,
            origQuat: movedGroup.quaternion.clone(),
            elapsed: 0,
            duration: moveDur,
            // Capturing ground pieces glide smoothly into the target square; knights leap over pieces
            arcHeight: isKnight ? (isCapture ? 1.08 : 1.15) : isCapture ? 0.035 : 0.28,
            strikeLeanRad,
            strikeLeanAxis,
          });
        }
      }
    }

    for (const [sq, entry] of Array.from(this.pieceMap.entries())) {
      const want = desired.get(sq);
      if (!want || want.type !== entry.type || want.color !== entry.color) {
        this.pieceGroup.remove(entry.group);
        this.pieceMap.delete(sq);
      }
    }

    for (const [sq, want] of desired.entries()) {
      const existing = this.pieceMap.get(sq);
      if (existing) {
        if (existing.group !== animatedMovedObj) {
          squareToWorld(sq, existing.group.position);
        }
        continue;
      }
      const mats = want.color === 'w' ? this.whitePieceMats : this.blackPieceMats;
      const group = buildSculptedPiece(
        want.type,
        want.color,
        this.pieceGeoCache,
        mats,
        this.enableShadows,
      );
      squareToWorld(sq, group.position);
      this.pieceGroup.add(group);
      this.pieceMap.set(sq, { group, type: want.type, color: want.color });
    }

    const graveyardSlot = this.rebuildCapturedTrays(
      counts,
      pendingCaptureSweep
        ? { color: pendingCaptureSweep.victimColor, type: pendingCaptureSweep.victimType }
        : null,
    );

    if (pendingCaptureSweep && !this.powerSaveMode) {
      const {
        victimObj,
        victimColor,
        victimStartPos,
        attackerStartPos,
        attackerEndPos,
        impactDelaySec,
      } = pendingCaptureSweep;
      const sideSign = victimColor === 'w' ? 1 : -1;
      const endPos = graveyardSlot
        ? graveyardSlot.pos.clone()
        : new THREE.Vector3(sideSign * 5.77, TABLE_SURFACE_Y, 2.8);

      // Compute sweeping Bezier curve: initial knock follows the attacker's strike momentum,
      // then arcs smoothly outward over the walnut border toward the captured piece's graveyard slot
      const attackDir = new THREE.Vector3().subVectors(attackerEndPos, attackerStartPos);
      attackDir.y = 0;
      if (attackDir.lengthSq() > 1e-5) {
        attackDir.normalize();
      } else {
        attackDir.set(sideSign, 0, 0);
      }

      const toGraveX = endPos.x - victimStartPos.x;
      const toGraveZ = endPos.z - victimStartPos.z;
      const controlPos = new THREE.Vector3(
        victimStartPos.x + attackDir.x * 1.35 + toGraveX * 0.44,
        BOARD_TOP_Y,
        victimStartPos.z + attackDir.z * 1.35 + toGraveZ * 0.44,
      );

      // Tilt away from the initial sweeping direction
      const sweepInitDir = new THREE.Vector3(
        controlPos.x - victimStartPos.x,
        0,
        controlPos.z - victimStartPos.z,
      );
      if (sweepInitDir.lengthSq() > 1e-5) {
        sweepInitDir.normalize();
      } else {
        sweepInitDir.set(sideSign, 0, 0);
      }
      const tiltAxis = new THREE.Vector3().crossVectors(_captureUp, sweepInitDir).normalize();
      const spinSign = sweepInitDir.z >= 0 ? 1 : -1;

      // Locate the piece's flat contact shadow disc so we can hide it while airborne
      let contactShadow: THREE.Object3D | null = null;
      for (const child of victimObj.children) {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && mesh.material === this.pieceContactShadowMat) {
          contactShadow = mesh;
          break;
        }
      }

      victimObj.position.copy(victimStartPos);
      victimObj.scale.setScalar(1);
      this.captureSweepGroup.add(victimObj);

      const distToGrave = Math.hypot(toGraveX, toGraveZ);
      const sweepDuration = THREE.MathUtils.clamp(0.46 + distToGrave * 0.032, 0.5, 0.74);

      this.captureSweeps.push({
        obj: victimObj,
        contactShadow,
        origQuat: victimObj.quaternion.clone(),
        startPos: victimStartPos,
        controlPos,
        endPos,
        tiltAxis,
        maxTiltRad: 0.48,
        spinYawRad: 0.54 * spinSign,
        peakLiftY: 0.82,
        delay: impactDelaySec,
        elapsed: 0,
        duration: sweepDuration,
        targetScale: 0.68,
        revealGraveyardMesh: graveyardSlot?.mesh ?? null,
      });
    }
  }

  private finalizeCaptureSweeps(): void {
    if (this.captureSweeps.length === 0 && this.captureSweepGroup.children.length === 0) {
      return;
    }
    for (const sweep of this.captureSweeps) {
      if (sweep.contactShadow) {
        sweep.contactShadow.visible = true;
      }
      if (sweep.revealGraveyardMesh) {
        sweep.revealGraveyardMesh.visible = true;
      }
      this.captureSweepGroup.remove(sweep.obj);
    }
    this.captureSweeps = [];
    while (this.captureSweepGroup.children.length > 0) {
      this.captureSweepGroup.remove(this.captureSweepGroup.children[0]);
    }
  }

  private rebuildCapturedTrays(
    onBoardCounts: Record<PieceColor, Record<PieceType, number>>,
    hideLatestForSweep?: { color: PieceColor; type: PieceType } | null,
  ): { pos: THREE.Vector3; mesh: THREE.Group } | null {
    while (this.capturedGroup.children.length > 0) {
      this.capturedGroup.remove(this.capturedGroup.children[0]);
    }
    const startCounts: Record<PieceType, number> = { q: 1, r: 2, b: 2, n: 2, p: 8, k: 1 };
    const order: PieceType[] = ['q', 'r', 'b', 'n', 'p'];
    let sweptSlot: { pos: THREE.Vector3; mesh: THREE.Group } | null = null;

    (['w', 'b'] as PieceColor[]).forEach((color) => {
      const missing: PieceType[] = [];
      for (const type of order) {
        const diff = Math.max(0, startCounts[type] - onBoardCounts[color][type]);
        for (let i = 0; i < diff; i++) missing.push(type);
      }

      const mats = color === 'w' ? this.whitePieceMats : this.blackPieceMats;
      const sideSign = color === 'w' ? 1 : -1;

      // Hide the last matching slot in the graveyard while the newly captured piece is flying toward it
      let hideIdx = -1;
      if (hideLatestForSweep && hideLatestForSweep.color === color) {
        for (let i = missing.length - 1; i >= 0; i--) {
          if (missing[i] === hideLatestForSweep.type) {
            hideIdx = i;
            break;
          }
        }
      }

      missing.forEach((type, idx) => {
        const piece = buildSculptedPiece(
          type,
          color,
          this.pieceGeoCache,
          mats,
          this.enableShadows,
        );
        piece.scale.setScalar(0.68);
        const col = Math.floor(idx / 8);
        const row = idx % 8;
        const x = sideSign * (5.15 + col * 0.62);
        const z = (row - 3.5) * 0.72;
        piece.position.set(x, TABLE_SURFACE_Y, z);
        piece.userData = { capturedType: type, capturedColor: color };
        if (idx === hideIdx) {
          piece.visible = false;
          sweptSlot = { pos: new THREE.Vector3(x, TABLE_SURFACE_Y, z), mesh: piece };
        }
        this.capturedGroup.add(piece);
      });
    });

    return sweptSlot;
  }

  private syncOverlays(state: SceneVisualState): void {
    if (state.selectedSquare) {
      squareToWorld(state.selectedSquare, _tmpVec);
      this.selectedRing.position.set(_tmpVec.x, BOARD_TOP_Y + 0.024, _tmpVec.z);
      this.selectedRing.visible = true;
    } else {
      this.selectedRing.visible = false;
    }

    if (state.checkSquare) {
      squareToWorld(state.checkSquare, _tmpVec);
      this.checkRing.position.set(_tmpVec.x, BOARD_TOP_Y + 0.025, _tmpVec.z);
      this.checkRing.visible = true;
    } else {
      this.checkRing.visible = false;
    }

    if (state.lastMove) {
      squareToWorld(state.lastMove.from, _tmpVec);
      this.lastFromPlate.position.set(_tmpVec.x, BOARD_TOP_Y + 0.018, _tmpVec.z);
      this.lastFromPlate.visible = true;

      squareToWorld(state.lastMove.to, _tmpVec);
      this.lastToPlate.position.set(_tmpVec.x, BOARD_TOP_Y + 0.018, _tmpVec.z);
      this.lastToPlate.visible = true;
    } else {
      this.lastFromPlate.visible = false;
      this.lastToPlate.visible = false;
    }

    while (this.legalMarkerGroup.children.length > 0) {
      this.legalMarkerGroup.remove(this.legalMarkerGroup.children[0]);
    }
    for (const target of state.legalTargets) {
      squareToWorld(target.square, _tmpVec);
      if (target.isCapture) {
        const ring = new THREE.Mesh(this.legalCaptureGeo, this.legalCaptureMat);
        ring.rotation.x = -Math.PI / 2;
        ring.position.set(_tmpVec.x, BOARD_TOP_Y + 0.026, _tmpVec.z);
        this.legalMarkerGroup.add(ring);
      } else {
        const disc = new THREE.Mesh(this.legalQuietGeo, this.legalQuietMat);
        disc.position.set(_tmpVec.x, BOARD_TOP_Y + 0.022, _tmpVec.z);
        this.legalMarkerGroup.add(disc);
      }
    }
  }

  private applyMaterialSetToPieceGroup(
    group: THREE.Group,
    color: PieceColor,
    targetSet: PieceMaterialSet,
  ): void {
    const baseSet = color === 'w' ? this.whitePieceMats : this.blackPieceMats;
    for (const child of group.children) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || mesh.material === this.pieceContactShadowMat) continue;
      let slot = mesh.userData.pieceMatSlot as 'body' | 'collar' | 'groove' | undefined;
      if (!slot) {
        if (mesh.material === baseSet.collar) slot = 'collar';
        else if (mesh.material === baseSet.groove) slot = 'groove';
        else slot = 'body';
        mesh.userData.pieceMatSlot = slot;
      }
      mesh.material = targetSet[slot];
    }
  }

  private syncSpeechHighlights(highlights: SpeechPieceHighlight[]): void {
    // 1. Restore any previously highlighted piece groups to their base wood materials & board height
    for (const [group, color] of this.highlightedPieceGroups.entries()) {
      const baseSet = color === 'w' ? this.whitePieceMats : this.blackPieceMats;
      this.applyMaterialSetToPieceGroup(group, color, baseSet);
      const isMoving = this.animations.some((a) => a.obj === group);
      if (!isMoving) {
        group.position.y = BOARD_TOP_Y;
      }
    }
    this.highlightedPieceGroups.clear();

    while (this.speechHighlightGroup.children.length > 0) {
      this.speechHighlightGroup.remove(this.speechHighlightGroup.children[0]);
    }

    if (!highlights || highlights.length === 0) {
      this.activeSpeechHighlights = [];
      this.speechPulseTime = 0;
      return;
    }

    const nextActive: SpeechPieceHighlight[] = [];
    for (const item of highlights) {
      if (!item.square || item.square.length !== 2) continue;
      const entry = this.pieceMap.get(item.square);
      if (!entry) continue;

      nextActive.push(item);
      const targetMats =
        entry.color === 'w'
          ? item.role === 'danger'
            ? this.whiteDangerMats
            : this.whiteAttackerMats
          : item.role === 'danger'
            ? this.blackDangerMats
            : this.blackAttackerMats;

      this.applyMaterialSetToPieceGroup(entry.group, entry.color, targetMats);
      this.highlightedPieceGroups.set(entry.group, entry.color);

      squareToWorld(item.square, _tmpVec);
      const discMat =
        item.role === 'danger' ? this.speechDangerDiscMat : this.speechAttackerDiscMat;
      const ringMat =
        item.role === 'danger' ? this.speechDangerRingMat : this.speechAttackerRingMat;

      const disc = new THREE.Mesh(this.speechHaloDiscGeo, discMat);
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(_tmpVec.x, BOARD_TOP_Y + 0.023, _tmpVec.z);
      disc.userData.isSpeechDisc = true;
      this.speechHighlightGroup.add(disc);

      const ring = new THREE.Mesh(this.speechHaloRingGeo, ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(_tmpVec.x, BOARD_TOP_Y + 0.027, _tmpVec.z);
      ring.userData.isSpeechRing = true;
      this.speechHighlightGroup.add(ring);
    }

    if (this.activeSpeechHighlights.length === 0 && nextActive.length > 0) {
      this.speechPulseTime = 0;
    }
    this.activeSpeechHighlights = nextActive;
  }

  private syncArrows(arrows: SuggestionArrow[]): void {
    while (this.arrowGroup.children.length > 0) {
      const child = this.arrowGroup.children[0] as THREE.Mesh;
      this.arrowGroup.remove(child);
      child.geometry.dispose();
      (child.material as THREE.Material).dispose();
    }
    if (arrows.length === 0) return;

    const buildArrowGeometry = (
      halfShaft: number,
      halfHead: number,
      tailOffset: number,
      neckDist: number,
      tipDist: number,
      pad = 0,
    ): THREE.ShapeGeometry => {
      const s = new THREE.Shape();
      s.moveTo(-(halfShaft + pad), -(tailOffset - pad * 0.85));
      s.lineTo(-(halfShaft + pad), -(neckDist - pad * 0.55));
      s.lineTo(-(halfHead + pad), -(neckDist - pad * 0.55));
      s.lineTo(0, -(tipDist + pad * 1.3));
      s.lineTo(halfHead + pad, -(neckDist - pad * 0.55));
      s.lineTo(halfShaft + pad, -(neckDist - pad * 0.55));
      s.lineTo(halfShaft + pad, -(tailOffset - pad * 0.85));
      s.closePath();
      const geo = new THREE.ShapeGeometry(s);
      // Rotate flat onto the XZ board plane so -Y in 2D shape points along +Z toward target square
      geo.rotateX(-Math.PI / 2);
      return geo;
    };

    arrows.forEach((arrow, idx) => {
      const start = squareToWorld(arrow.from);
      const end = squareToWorld(arrow.to);
      const dx = end.x - start.x;
      const dz = end.z - start.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.2) return;

      const dirX = dx / dist;
      const dirZ = dz / dist;
      const angle = Math.atan2(dirX, dirZ);

      // Flat 2D arrow cleanly elevated above square plates & rings (no 3D extrusion, zero Z-fighting)
      const arrowY = BOARD_TOP_Y + 0.032 + idx * 0.004;
      const tailOffset = 0.13;
      const tipDist = Math.max(0.34, dist - 0.05);
      const headLen = Math.min(0.4, Math.max(0.25, (tipDist - tailOffset) * 0.42));
      const neckDist = Math.max(tailOffset + 0.06, tipDist - headLen);
      const halfShaft = 0.084;
      const halfHead = 0.228;

      // Gold, Cyan, Rose, and Transparent Lila (fork) glowing palette
      const palette =
        arrow.kind === 'fork'
          ? { coreColor: 0xc084fc, glowColor: 0xe9d5ff }
          : arrow.kind === 'trial-2' || arrow.kind === 'secondary'
            ? { coreColor: 0x38bdf8, glowColor: 0x7dd3fc }
            : arrow.kind === 'trial-3'
              ? { coreColor: 0xfb7185, glowColor: 0xfda4af }
              : { coreColor: 0xffcf54, glowColor: 0xffe082 };

      const coreHex = arrow.customColorHex ?? palette.coreColor;
      const glowHex = arrow.customColorHex ?? palette.glowColor;
      const scaleAlpha = arrow.opacityScale ?? 1;

      const outerGlowOpacity = (arrow.kind === 'fork' ? 0.15 : 0.16) * scaleAlpha;
      const innerGlowOpacity = (arrow.kind === 'fork' ? 0.24 : 0.24) * scaleAlpha;
      const coreTranslucentOpacity = (arrow.kind === 'fork' ? 0.48 : 0.44) * scaleAlpha;

      // 1) Wide soft outer additive halo (airy glow across wood grain & square lines)
      const outerHaloGeo = buildArrowGeometry(
        halfShaft,
        halfHead,
        tailOffset,
        neckDist,
        tipDist,
        0.048,
      );
      const outerHaloMat = new THREE.MeshBasicMaterial({
        color: glowHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: outerGlowOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -4 - idx * 3,
        polygonOffsetUnits: -4 - idx * 3,
      });
      const outerHaloMesh = new THREE.Mesh(outerHaloGeo, outerHaloMat);
      outerHaloMesh.userData.baseOpacity = outerGlowOpacity;
      outerHaloMesh.renderOrder = 12 + idx * 3;
      outerHaloMesh.position.set(start.x, arrowY - 0.001, start.z);
      outerHaloMesh.rotation.y = angle;
      this.arrowGroup.add(outerHaloMesh);

      // 2) Tight inner additive bloom (soft luminous edge & body radiance)
      const innerGlowGeo = buildArrowGeometry(
        halfShaft,
        halfHead,
        tailOffset,
        neckDist,
        tipDist,
        0.018,
      );
      const innerGlowMat = new THREE.MeshBasicMaterial({
        color: glowHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: innerGlowOpacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -5 - idx * 3,
        polygonOffsetUnits: -5 - idx * 3,
      });
      const innerGlowMesh = new THREE.Mesh(innerGlowGeo, innerGlowMat);
      innerGlowMesh.userData.baseOpacity = innerGlowOpacity;
      innerGlowMesh.renderOrder = 13 + idx * 3;
      innerGlowMesh.position.set(start.x, arrowY - 0.0005, start.z);
      innerGlowMesh.rotation.y = angle;
      this.arrowGroup.add(innerGlowMesh);

      // 3) Semi-transparent arrow body so wood grain & thin lines stay visible underneath
      const arrowGeo = buildArrowGeometry(halfShaft, halfHead, tailOffset, neckDist, tipDist, 0);
      const arrowMat = new THREE.MeshBasicMaterial({
        color: coreHex,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: coreTranslucentOpacity,
        blending: THREE.NormalBlending,
        depthWrite: false,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -6 - idx * 3,
        polygonOffsetUnits: -6 - idx * 3,
      });
      const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
      arrowMesh.userData.baseOpacity = coreTranslucentOpacity;
      arrowMesh.renderOrder = 14 + idx * 3;
      arrowMesh.position.set(start.x, arrowY, start.z);
      arrowMesh.rotation.y = angle;
      this.arrowGroup.add(arrowMesh);
    });
  }

  private pickSquare(
    clientX: number,
    clientY: number,
    preferPiece = false,
    excludePieceSquare: string | null = null,
  ): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    _rayMouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _rayMouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(_rayMouse, this.camera);

    const hits = this.raycaster.intersectObjects(this.hitboxes, false);
    const floorSq = hits.length > 0 ? ((hits[0].object.userData.square as string) || null) : null;
    const floorDist = hits.length > 0 ? hits[0].distance : Infinity;

    // Always respect an active selection's legal destinations (both empty squares AND captures)
    // so an intervening tall piece never steals a click/touch aimed at a legal target square!
    const selSq = this.latestSyncedState?.selectedSquare ?? null;
    const legalTargets = this.latestSyncedState?.legalTargets;
    let floorIsEmptyLegalTarget = false;
    if (selSq && floorSq && legalTargets) {
      for (let i = 0; i < legalTargets.length; i++) {
        if (legalTargets[i].square === floorSq && !legalTargets[i].isCapture) {
          floorIsEmptyLegalTarget = true;
          break;
        }
      }
    }

    // Analytic zero-GC 3D piece-cylinder intersection so touching any part of a 3D chess figure
    // (crown, knight head, torso, or base) selects/drags/captures that figure on the 1st try
    // instead of shooting through the figure onto the tile behind it.
    if (this.pieceMap.size > 0) {
      const ro = this.raycaster.ray.origin;
      const rd = this.raycaster.ray.direction;
      const a = rd.x * rd.x + rd.z * rd.z;
      let bestPieceSq: string | null = null;
      let bestPieceT = floorDist + 0.35;
      let bestLegalCaptureSq: string | null = null;
      let bestLegalCaptureT = floorDist + 0.45;

      const rayHitsCylinder = (
        cx: number,
        cz: number,
        yBottom: number,
        yTop: number,
        radius: number,
      ): number => {
        let tMinY = -Infinity;
        let tMaxY = Infinity;
        if (Math.abs(rd.y) > 1e-6) {
          const ty0 = (yBottom - ro.y) / rd.y;
          const ty1 = (yTop - ro.y) / rd.y;
          tMinY = Math.min(ty0, ty1);
          tMaxY = Math.max(ty0, ty1);
        } else if (ro.y < yBottom || ro.y > yTop) {
          return Infinity;
        }

        let tEnter = tMinY;
        let tExit = tMaxY;
        if (a > 1e-6) {
          const dx = ro.x - cx;
          const dz = ro.z - cz;
          const b = 2 * (dx * rd.x + dz * rd.z);
          const c = dx * dx + dz * dz - radius * radius;
          const disc = b * b - 4 * a * c;
          if (disc < 0) return Infinity;
          const sqrtDisc = Math.sqrt(disc);
          const t0 = (-b - sqrtDisc) / (2 * a);
          const t1 = (-b + sqrtDisc) / (2 * a);
          tEnter = Math.max(tEnter, t0);
          tExit = Math.min(tExit, t1);
        } else {
          const dx = ro.x - cx;
          const dz = ro.z - cz;
          if (dx * dx + dz * dz > radius * radius) return Infinity;
        }

        const tHit = Math.max(0.05, tEnter);
        return tHit <= tExit ? tHit : Infinity;
      };

      for (const [sq, entry] of this.pieceMap.entries()) {
        if (excludePieceSquare && sq === excludePieceSquare) continue;
        // Never let an already-selected piece's crown block clicking a different square behind it
        if (!preferPiece && selSq && sq === selSq && floorSq && floorSq !== selSq) continue;

        const dims = PIECE_TIP_DIMENSIONS[entry.type];
        const cx = entry.group.position.x;
        const cz = entry.group.position.z;
        const midY = BOARD_TOP_Y + dims.headHeight * 0.44;
        const topY = BOARD_TOP_Y + dims.headHeight + 0.03;
        const lowerRadius = dims.baseRadius * 1.05;
        const upperRadius =
          entry.type === 'p'
            ? dims.baseRadius * 0.88
            : Math.max(dims.headRadius * 1.1, dims.baseRadius * 0.68);

        const tLower = rayHitsCylinder(cx, cz, BOARD_TOP_Y, midY, lowerRadius);
        const tUpper = rayHitsCylinder(cx, cz, midY, topY, upperRadius);
        const tHit = Math.min(tLower, tUpper);

        if (tHit < Infinity) {
          let isLegalCapture = false;
          if (selSq && legalTargets) {
            for (let i = 0; i < legalTargets.length; i++) {
              if (legalTargets[i].square === sq && legalTargets[i].isCapture) {
                isLegalCapture = true;
                break;
              }
            }
          }
          if (isLegalCapture && tHit < bestLegalCaptureT) {
            bestLegalCaptureT = tHit;
            bestLegalCaptureSq = sq;
          }
          if (tHit < bestPieceT) {
            bestPieceT = tHit;
            bestPieceSq = sq;
          }
        }
      }

      if (bestLegalCaptureSq) {
        return bestLegalCaptureSq;
      }
      if (floorIsEmptyLegalTarget) {
        return floorSq;
      }
      if (bestPieceSq) {
        return bestPieceSq;
      }
    }

    return floorSq;
  }

  private cancelActiveDrag(restorePiecePosition: boolean): void {
    const dom = this.renderer?.domElement;
    if (dom && this.activeDragPointerId !== null) {
      try {
        if (dom.hasPointerCapture(this.activeDragPointerId)) {
          dom.releasePointerCapture(this.activeDragPointerId);
        }
      } catch {
        // Ignore if pointer capture already released by browser
      }
    }
    if (restorePiecePosition && this.dragPieceGroup) {
      this.dragPieceGroup.position.copy(this.dragPieceOrigPos);
      this.dragPieceGroup.quaternion.identity();
      this.requestRender();
    }
    this.dragOriginSquare = null;
    this.activeDragPointerId = null;
    this.dragPieceGroup = null;
    this.dragMovedEnough = false;
    this.dragWasAlreadySelected = false;
    if (dom) {
      dom.style.cursor = this.cameraPivotLocked ? 'default' : 'grab';
    }
  }

  private isPointerOnCoord8(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    _rayMouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _rayMouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.coordRaycaster.setFromCamera(_rayMouse, this.camera);

    // Direct raycast against the embossed "8" coordinate plaques on the board rim
    const coord8Meshes = this.coordGroup.children.filter((obj) => obj.userData?.coordLabel === '8');
    if (coord8Meshes.length > 0 && this.coordRaycaster.intersectObjects(coord8Meshes, false).length > 0) {
      return true;
    }

    // Generous proximity fallback on the board top plane around both "8" coordinate plaques (±4.22, -3.5)
    if (this.coordRaycaster.ray.intersectPlane(_dogPlane, _tmpVec)) {
      const distLeft = Math.hypot(_tmpVec.x - -4.22, _tmpVec.z - -3.5);
      const distRight = Math.hypot(_tmpVec.x - 4.22, _tmpVec.z - -3.5);
      if (distLeft <= 0.34 || distRight <= 0.34) {
        return true;
      }
    }
    return false;
  }

  private handleDblClick(e: MouseEvent): void {
    if (!this.callbacks.onSecretCoord8DoubleClick) return;
    if (this.isPointerOnCoord8(e.clientX, e.clientY)) {
      e.preventDefault();
      this.callbacks.onSecretCoord8DoubleClick();
    }
  }

  private handlePointerDown(e: PointerEvent): void {
    // While actively dragging a piece, ignore stray secondary fingers so OrbitControls never hijacks the board
    if (this.activeDragPointerId !== null) {
      if (e.pointerId !== this.activeDragPointerId) {
        e.stopImmediatePropagation();
      }
      return;
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (!e.isPrimary) return;
    if (this.resignDecompositionActive || this.antiEntropyActive) return;

    this.pointerDownPos.x = e.clientX;
    this.pointerDownPos.y = e.clientY;
    this.pointerConsumedOnDownId = null;

    // Immediately restore upright piece positions if a wild dog / hamster showcase is active
    // and the user touches the board so raycasting hits exact true piece positions.
    const initialHitSq = this.pickSquare(e.clientX, e.clientY, true);
    if (initialHitSq) {
      if (this.wildDogPhase !== 'idle') {
        this.stopWildDogRun(true);
      }
      if (this.hamsterActive) {
        this.stopHamsterChase();
      }
    }

    const downSq = initialHitSq ? this.pickSquare(e.clientX, e.clientY, true) : null;
    if (!downSq) {
      return;
    }

    // Immediate override path: fires in capture phase BEFORE OrbitControls ever sees pointerdown!
    if (this.callbacks.onBoardPointerDown) {
      const res = this.callbacks.onBoardPointerDown(downSq);
      if (res.action === 'moved' || res.action === 'preselected') {
        e.stopImmediatePropagation();
        if (e.pointerType !== 'mouse') {
          e.preventDefault();
        }
        this.pointerConsumedOnDownId = e.pointerId;
        this.renderer.domElement.style.cursor = 'pointer';
        return;
      }
      if (res.action === 'drag-start') {
        e.stopImmediatePropagation();
        if (e.pointerType !== 'mouse') {
          e.preventDefault();
        }
        this.dragOriginSquare = downSq;
        this.activeDragPointerId = e.pointerId;
        this.dragMovedEnough = false;
        this.dragWasAlreadySelected = Boolean(res.wasAlreadySelected);

        const entry = this.pieceMap.get(downSq);
        if (entry) {
          this.dragPieceGroup = entry.group;
          // Cancel any in-flight piece slide animation on this piece so it never fights the player's finger
          this.animations = this.animations.filter((a) => a.obj !== entry.group);
          squareToWorld(downSq, this.dragPieceOrigPos);
          // Immediate tactile micro-lift on touch so the piece feels alive instantly
          entry.group.position.set(this.dragPieceOrigPos.x, BOARD_TOP_Y + 0.08, this.dragPieceOrigPos.z);
          entry.group.quaternion.identity();
          this.requestRender();
        } else {
          this.dragPieceGroup = null;
        }

        try {
          this.renderer.domElement.setPointerCapture(e.pointerId);
        } catch {
          // Ignore if browser rejects synthetic pointer capture
        }
        this.renderer.domElement.style.cursor = 'grabbing';
        return;
      }
      return;
    }

    // Fallback path if onBoardPointerDown is not supplied
    if (this.callbacks.canDragPieceAtSquare?.(downSq)) {
      e.stopImmediatePropagation();
      if (e.pointerType !== 'mouse') {
        e.preventDefault();
      }
      this.dragOriginSquare = downSq;
      this.activeDragPointerId = e.pointerId;
      this.dragMovedEnough = false;
      this.dragWasAlreadySelected = this.latestSyncedState?.selectedSquare === downSq;
      const entry = this.pieceMap.get(downSq);
      if (entry) {
        this.dragPieceGroup = entry.group;
        this.animations = this.animations.filter((a) => a.obj !== entry.group);
        squareToWorld(downSq, this.dragPieceOrigPos);
      }
      try {
        this.renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      this.renderer.domElement.style.cursor = 'grabbing';
    }
  }

  private handlePointerCancel(e: PointerEvent): void {
    if (this.pointerConsumedOnDownId === e.pointerId) {
      this.pointerConsumedOnDownId = null;
      e.stopImmediatePropagation();
      return;
    }
    if (this.activeDragPointerId !== null && e.pointerId === this.activeDragPointerId) {
      e.stopImmediatePropagation();
      this.cancelActiveDrag(true);
    }
  }

  private handlePointerUp(e: PointerEvent): void {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (this.resignDecompositionActive || this.antiEntropyActive) return;

    if (this.pointerConsumedOnDownId === e.pointerId) {
      this.pointerConsumedOnDownId = null;
      e.stopImmediatePropagation();
      return;
    }

    const dragFrom = this.dragOriginSquare;
    if (dragFrom && this.activeDragPointerId === e.pointerId) {
      e.stopImmediatePropagation();
      const wasMoved = this.dragMovedEnough;
      const wasAlreadySelected = this.dragWasAlreadySelected;
      const dragGroup = this.dragPieceGroup;
      const origPos = this.dragPieceOrigPos.clone();

      // Release pointer capture & clear drag tracking before invoking React callbacks
      const dom = this.renderer.domElement;
      try {
        if (dom.hasPointerCapture(e.pointerId)) {
          dom.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore
      }
      this.dragOriginSquare = null;
      this.activeDragPointerId = null;
      this.dragPieceGroup = null;
      this.dragMovedEnough = false;
      this.dragWasAlreadySelected = false;
      dom.style.cursor = 'pointer';

      // Exclude the dragged piece itself so raycasting hits the target square/enemy piece underneath!
      const dropSq = this.pickSquare(e.clientX, e.clientY, false, dragFrom);

      if (wasMoved && dropSq && dropSq !== dragFrom) {
        const moved = this.callbacks.onDragMove?.(dragFrom, dropSq);
        if (moved) {
          // syncPieces will smoothly settle the piece from its lifted drop position onto dropSq
          this.requestRender();
          return;
        }
        // Dropped on an illegal square: snap piece cleanly back onto its origin square and keep it selected
        if (dragGroup) {
          dragGroup.position.copy(origPos);
          dragGroup.quaternion.identity();
        }
        this.requestRender();
        return;
      }

      // Tap / release back on origin square: seat piece smoothly back onto the board
      if (dragGroup) {
        dragGroup.position.copy(origPos);
        dragGroup.quaternion.identity();
      }
      if (!wasMoved && wasAlreadySelected) {
        // Tapping an ALREADY-selected piece toggles selection off (unless auto-selected by arrow)
        this.callbacks.onSquareClick(dragFrom);
      }
      this.requestRender();
      return;
    }

    const travel = Math.hypot(
      e.clientX - this.pointerDownPos.x,
      e.clientY - this.pointerDownPos.y,
    );
    const maxTapTravel = e.pointerType === 'touch' ? 28 : 16;
    if (travel > maxTapTravel) return;

    // Touch/pen double-tap fallback for the developer-only "8" coordinate secret trigger
    if (this.callbacks.onSecretCoord8DoubleClick && e.pointerType !== 'mouse') {
      if (this.isPointerOnCoord8(e.clientX, e.clientY)) {
        const now = performance.now();
        if (now - this.lastCoord8TapMs <= 420) {
          this.lastCoord8TapMs = 0;
          this.callbacks.onSecretCoord8DoubleClick();
          return;
        }
        this.lastCoord8TapMs = now;
      }
    }

    const sq = this.pickSquare(e.clientX, e.clientY, false);
    if (sq) {
      const handledByMove = this.callbacks.onSquareClick(sq);
      if (handledByMove) {
        return;
      }
    }

    if (this.calcPreviewActive) {
      if (this.calcWaitingForClick) {
        this.confirmNextCalculationBranch();
      }
      return;
    }

    if (this.treeSweepPhase !== 'idle' && this.treeFinalized) {
      if (sq && this.callbacks.onTreeSquareClick) {
        this.callbacks.onTreeSquareClick(sq);
      }
    }
  }

  private handlePointerMove(e: PointerEvent): void {
    if (this.resignDecompositionActive || this.antiEntropyActive) return;
    const isDraggingPiece =
      Boolean(this.dragOriginSquare) && this.activeDragPointerId === e.pointerId;

    if (isDraggingPiece) {
      e.stopImmediatePropagation();
      if (e.pointerType !== 'mouse') {
        e.preventDefault();
      }

      const travel = Math.hypot(
        e.clientX - this.pointerDownPos.x,
        e.clientY - this.pointerDownPos.y,
      );
      if (!this.dragMovedEnough && travel > 5) {
        this.dragMovedEnough = true;
      }

      if (this.dragMovedEnough && this.dragPieceGroup) {
        const rect = this.renderer.domElement.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          _rayMouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          _rayMouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          this.raycaster.setFromCamera(_rayMouse, this.camera);
          if (this.raycaster.ray.intersectPlane(_dragPlane, _dragHit)) {
            const clampedX = THREE.MathUtils.clamp(_dragHit.x, -4.15, 4.15);
            const clampedZ = THREE.MathUtils.clamp(_dragHit.z, -4.15, 4.15);
            this.dragPieceGroup.position.set(clampedX, BOARD_TOP_Y + 0.34, clampedZ);
            this.dragPieceGroup.quaternion.identity();
          }
        }
      }

      const hoverSq = this.pickSquare(e.clientX, e.clientY, false, this.dragOriginSquare);
      if (hoverSq !== this.hoveredSquare) {
        this.hoveredSquare = hoverSq;
        if (hoverSq) {
          squareToWorld(hoverSq, _tmpVec);
          this.hoverRing.position.set(_tmpVec.x, BOARD_TOP_Y + 0.021, _tmpVec.z);
          this.hoverRing.visible = true;
        } else {
          this.hoverRing.visible = false;
        }
      }
      this.renderer.domElement.style.cursor = 'grabbing';
      this.requestRender();
      return;
    }

    const now = performance.now();
    const minIntervalMs = this.powerSaveMode ? 120 : 40;
    if (now - this.lastHoverRaycastTime < minIntervalMs) return;
    this.lastHoverRaycastTime = now;

    const sq = this.pickSquare(e.clientX, e.clientY, false);
    if (sq !== this.hoveredSquare) {
      this.hoveredSquare = sq;
      if (sq) {
        squareToWorld(sq, _tmpVec);
        this.hoverRing.position.set(_tmpVec.x, BOARD_TOP_Y + 0.021, _tmpVec.z);
        this.hoverRing.visible = true;
        this.renderer.domElement.style.cursor = 'pointer';
      } else {
        this.hoverRing.visible = false;
        this.renderer.domElement.style.cursor = this.cameraPivotLocked ? 'default' : 'grab';
      }
      this.requestRender();
    }
  }

  /**
   * Solves for maximum-extent 3D camera distance and sub-frustum `setViewOffset` so the wooden
   * chessboard fills the viewport while consolidating remaining empty space into a clean
   * unobstructed upper-right void when Chess Angel is visible.
   */
  private frameCameraPoseForViewport(
    preset: CameraPreset,
    w: number,
    h: number,
  ): { pos: THREE.Vector3; target: THREE.Vector3 } {
    const aspect = w / h;
    if (aspect < 1.0) {
      this.camera.fov = THREE.MathUtils.clamp(33 + (1.0 - aspect) * 12, 33, 40);
    } else {
      this.camera.fov = 33;
    }
    this.camera.aspect = aspect;

    const target = new THREE.Vector3();
    const dir = new THREE.Vector3();

    switch (preset) {
      case 'white':
        target.set(0, 0.16, 0.42);
        dir.set(0, 15.2, 10.3).normalize();
        break;
      case 'black':
        target.set(0, 0.16, -0.42);
        dir.set(0, 15.2, -10.3).normalize();
        break;
      case 'top':
        target.set(0, 0.04, 0);
        dir.set(0, 18.8, 0.65).normalize();
        break;
      case 'cinematic':
        target.set(0, 0.24, 0.15);
        dir.set(11.2, 8.4, 10.0).normalize();
        break;
    }

    // Exact 3D outer hull of the beveled mahogany board plus back/front-rank King Cross Pattée tips (y = 1.80 at z = ±3.50)
    // and back crown cushion rims (y = 1.45 at z = ±3.78) so the King's top never touches the upper HUD info line.
    const corners: ReadonlyArray<[number, number, number]> = [
      [-4.48, -0.22, -4.48],
      [4.48, -0.22, -4.48],
      [-4.48, -0.22, 4.48],
      [4.48, -0.22, 4.48],
      [-4.48, 0.06, -4.48],
      [4.48, 0.06, -4.48],
      [-4.48, 0.06, 4.48],
      [4.48, 0.06, 4.48],
      [-3.5, 1.8, -3.5],
      [-1.75, 1.8, -3.5],
      [0, 1.8, -3.5],
      [0.5, 1.8, -3.5],
      [1.75, 1.8, -3.5],
      [3.5, 1.8, -3.5],
      [-3.5, 1.8, 3.5],
      [-1.75, 1.8, 3.5],
      [0, 1.8, 3.5],
      [0.5, 1.8, 3.5],
      [1.75, 1.8, 3.5],
      [3.5, 1.8, 3.5],
      [-3.5, 1.45, -3.78],
      [0.5, 1.45, -3.78],
      [3.5, 1.45, -3.78],
      [-3.5, 1.45, 3.78],
      [0.5, 1.45, 3.78],
      [3.5, 1.45, 3.78],
    ];

    const eye = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const viewMat = new THREE.Matrix4();
    const projViewMat = new THREE.Matrix4();
    const pt = new THREE.Vector4();

    // Measure unshifted screen span first; `setViewOffset(w, h, offsetX, offsetY, w, h)` translates
    // all projected pixel coordinates by `(-offsetX, -offsetY)` without altering viewing angle or Z pivot.
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();

    const isPortrait = w < h;
    const leftPad = isPortrait
      ? Math.max(4, Math.round(w * 0.008))
      : Math.max(6, Math.min(12, Math.round(w * 0.006)));
    const availTop = isPortrait
      ? this.angelOverlayVisible
        ? Math.round(Math.min(188, h * 0.21))
        : w < 560
          ? 50
          : 43
      : h <= 540
        ? 33
        : 43;
    const availBottom = isPortrait
      ? h -
        Math.max(
          52,
          this.angelOverlayVisible
            ? Math.round(Math.max(52, Math.min(92, (h - w * 1.15) * 0.3)))
            : 52,
        )
      : h - (h <= 540 ? 33 : 43);

    // Reserve minimum right-side room (140px compact Tier-0 Angel column + 16px symmetric left/right clearance)
    // in landscape when Chess Angel is visible so the chessboard maximizes width while never touching Angel's modal.
    const minRightReserve = !isPortrait && this.angelOverlayVisible ? 156 : leftPad;
    const maxBoardW = Math.max(120, w - leftPad - minRightReserve);
    const maxBoardH = Math.max(120, availBottom - availTop);

    const measureUnshifted = (
      dist: number,
    ): { uMinX: number; uMaxX: number; uMinY: number; uMaxY: number; bw: number; bh: number } | null => {
      eye.copy(dir).multiplyScalar(dist).add(target);
      viewMat.lookAt(eye, target, up);
      viewMat.setPosition(eye);
      viewMat.invert();
      projViewMat.multiplyMatrices(this.camera.projectionMatrix, viewMat);
      let uMinX = Infinity;
      let uMaxX = -Infinity;
      let uMinY = Infinity;
      let uMaxY = -Infinity;
      for (let i = 0; i < corners.length; i++) {
        const c = corners[i];
        pt.set(c[0], c[1], c[2], 1).applyMatrix4(projViewMat);
        if (pt.w <= 0.05) return null;
        const px = (pt.x / pt.w + 1) * 0.5 * w;
        const py = (1 - pt.y / pt.w) * 0.5 * h;
        if (px < uMinX) uMinX = px;
        if (px > uMaxX) uMaxX = px;
        if (py < uMinY) uMinY = py;
        if (py > uMaxY) uMaxY = py;
      }
      return {
        uMinX,
        uMaxX,
        uMinY,
        uMaxY,
        bw: uMaxX - uMinX,
        bh: uMaxY - uMinY,
      };
    };

    let lo = 5.0;
    let hi = 44.0;
    for (let iter = 0; iter < 24; iter++) {
      const mid = (lo + hi) * 0.5;
      const m = measureUnshifted(mid);
      if (m && m.bw <= maxBoardW && m.bh <= maxBoardH) {
        hi = mid;
      } else {
        lo = mid;
      }
    }

    const finalBox = measureUnshifted(hi);
    if (finalBox) {
      const targetMinY = availTop + Math.max(0, (maxBoardH - finalBox.bh) * 0.42);
      let targetMinX: number;
      if (!isPortrait && this.angelOverlayVisible) {
        const { angelLeftX } = pickLandscapeAngelTierForBoard(w, h, finalBox.bw);
        targetMinX = Math.max(6, Math.round((angelLeftX - finalBox.bw) * 0.5));
      } else {
        targetMinX = Math.round((w - finalBox.bw) * 0.5);
      }
      const offsetX = Math.round(finalBox.uMinX - targetMinX);
      const offsetY = Math.round(finalBox.uMinY - targetMinY);
      this.camera.setViewOffset(w, h, offsetX, offsetY, w, h);
      this.camera.updateProjectionMatrix();
    }

    const pos = dir.clone().multiplyScalar(hi).add(target);
    return { pos, target };
  }

  /**
   * Projects 36 perimeter points of the beveled wooden board & piece crowns into screen pixels
   * and finds the largest unobstructed upper-right void rectangle outside the chessboard & TopBar,
   * returning its dynamic sizing budget (up to full native 554×740 portrait + modal when space permits)
   * while guaranteeing zero overlap with the chessboard's flared front-right edge in landscape.
   */
  private computeUpperRightVoid(
    w: number,
    h: number,
    camPos: THREE.Vector3,
    camTarget: THREE.Vector3,
  ): UpperRightVoidSpec {
    const up = new THREE.Vector3(0, 1, 0);
    const viewMat = new THREE.Matrix4();
    viewMat.lookAt(camPos, camTarget, up);
    viewMat.setPosition(camPos);
    viewMat.invert();

    const projViewMat = new THREE.Matrix4().multiplyMatrices(
      this.camera.projectionMatrix,
      viewMat,
    );
    const pt = new THREE.Vector4();

    // Sample perimeter points along all 4 board edges and top piece crowns
    const hullSamples: Array<[number, number, number]> = [];
    const steps = [-4.48, -2.24, 0, 2.24, 4.48];
    for (const s of steps) {
      hullSamples.push([s, -0.22, -4.48], [s, 0.06, -4.48]);
      hullSamples.push([s, -0.22, 4.48], [s, 0.06, 4.48]);
      hullSamples.push([-4.48, -0.22, s], [-4.48, 0.06, s]);
      hullSamples.push([4.48, -0.22, s], [4.48, 0.06, s]);
    }
    const centralPieceX = [-1.8, 0, 1.8];
    for (const cx of centralPieceX) {
      hullSamples.push([cx, 1.8, -3.5], [cx, 1.8, 3.5]);
    }
    // Corner Rooks (a1/h1/a8/h8) and flank Pawns along files a & h
    hullSamples.push(
      [-3.5, 1.16, -3.5],
      [3.5, 1.16, -3.5],
      [-3.5, 1.16, 3.5],
      [3.5, 1.16, 3.5],
      [-3.5, 0.95, -1.8],
      [3.5, 0.95, -1.8],
      [-3.5, 0.95, 0],
      [3.5, 0.95, 0],
      [-3.5, 0.95, 1.8],
      [3.5, 0.95, 1.8],
    );

    const projected: Array<{ px: number; py: number }> = [];
    let fullBoardMinLeftX = Infinity;
    let fullBoardMaxRightX = -Infinity;
    for (let i = 0; i < hullSamples.length; i++) {
      const c = hullSamples[i];
      pt.set(c[0], c[1], c[2], 1).applyMatrix4(projViewMat);
      if (pt.w <= 0.05) continue;
      const px = (pt.x / pt.w + 1) * 0.5 * w;
      const py = (1 - pt.y / pt.w) * 0.5 * h;
      projected.push({ px, py });
      if (px < fullBoardMinLeftX) {
        fullBoardMinLeftX = px;
      }
      if (px > fullBoardMaxRightX) {
        fullBoardMaxRightX = px;
      }
    }

    const isPortrait = w < h;
    const voidTopPx = w < 768 ? 26 : 32;
    const voidRightPx = w - (w < 768 ? 4 : 8);

    if (!isPortrait) {
      // When locked to a standard camera preset, resolve the exact same symmetric landscape Angel tier
      // around which `frameCameraPoseForViewport` centered the chessboard in `[0 .. angelLeftX]`,
      // preventing any feedback-loop tier drop after shifting the board rightward toward center.
      if (
        !this.userAdjustedCamera &&
        Number.isFinite(fullBoardMinLeftX) &&
        Number.isFinite(fullBoardMaxRightX)
      ) {
        const boardWidthPx = Math.max(0, fullBoardMaxRightX - fullBoardMinLeftX);
        const { tier, bestVoidH, targetHeightPx } = pickLandscapeAngelTierForBoard(
          w,
          h,
          boardWidthPx,
        );
        const targetWidthPx = tier.index > 0 ? tier.minWidthPx : 0;
        const bestVoidW =
          targetWidthPx > 0 ? Math.round(targetWidthPx / 0.97) : 140;
        const hasVoidSpace = tier.index > 0 && bestVoidH >= 132;
        return {
          voidWidthPx: bestVoidW,
          voidHeightPx: bestVoidH,
          targetWidthPx,
          targetHeightPx,
          hasVoidSpace,
        };
      }

      // Free-orbit camera fallback: bound width strictly against the rightmost projected pixel of the board
      const rawGapRight = Number.isFinite(fullBoardMaxRightX)
        ? Math.max(0, w - fullBoardMaxRightX)
        : Math.round(w * 0.25);
      const insetAndGap = rawGapRight >= 300 ? 24 : rawGapRight >= 210 ? 20 : 14;
      const safePortraitBudget = Math.max(0, Math.floor(rawGapRight - insetAndGap));
      const bestVoidH = Math.max(140, Math.min(h - 12, Math.round(h * 0.97)) - voidTopPx);
      const targetWidthPx = safePortraitBudget;
      const targetHeightPx = Math.round(bestVoidH * 0.97);
      const bestVoidW = Math.round(targetWidthPx / 0.97);
      const hasVoidSpace = targetWidthPx >= 136 && bestVoidH >= 132;

      return {
        voidWidthPx: bestVoidW,
        voidHeightPx: bestVoidH,
        targetWidthPx,
        targetHeightPx,
        hasVoidSpace,
      };
    }

    const minCandBottom = voidTopPx + 100;
    const maxCandBottom = Math.max(minCandBottom + 20, Math.min(h - 12, Math.round(h * 0.97)));

    let bestVoidW = 0;
    let bestVoidH = 0;
    let bestScore = -1;

    const sweepCount = 36;
    for (let s = 0; s <= sweepCount; s++) {
      const candBottomPx = Math.round(
        minCandBottom + ((maxCandBottom - minCandBottom) * s) / sweepCount,
      );
      let maxBoardRightX = -Infinity;
      let anyInBand = false;

      for (let i = 0; i < projected.length; i++) {
        const p = projected[i];
        if (p.py <= candBottomPx + 4) {
          anyInBand = true;
          if (p.px > maxBoardRightX) {
            maxBoardRightX = p.px;
          }
        }
      }

      let availW: number;
      if (!anyInBand) {
        // Strictly above the entire 3D board & pieces (portrait phones & portrait tablets)
        availW = Math.min(voidRightPx - 6, Math.round(w * (w < 560 ? 0.78 : 0.68)));
      } else {
        availW = Math.max(0, Math.round(voidRightPx - maxBoardRightX - 8));
      }
      const availH = Math.max(0, candBottomPx - voidTopPx);

      const aspectFit = Math.min(availW, availH * 0.72);
      const score = aspectFit + availW * 0.02 + availH * 0.025;
      if (score > bestScore) {
        bestScore = score;
        bestVoidW = availW;
        bestVoidH = availH;
      }
    }

    const targetWidthPx = Math.round(bestVoidW * 0.97);
    const targetHeightPx = Math.round(bestVoidH * 0.97);
    const hasVoidSpace = bestVoidW >= 132 && bestVoidH >= 132;

    return {
      voidWidthPx: bestVoidW,
      voidHeightPx: bestVoidH,
      targetWidthPx,
      targetHeightPx,
      hasVoidSpace,
    };
  }

  private emitUpperRightVoid(
    w: number,
    h: number,
    camPos: THREE.Vector3,
    camTarget: THREE.Vector3,
  ): void {
    if (!this.callbacks.onUpperRightVoidChange) return;
    const next = this.computeUpperRightVoid(w, h, camPos, camTarget);
    const prev = this.lastEmittedVoid;
    if (
      prev &&
      prev.hasVoidSpace === next.hasVoidSpace &&
      Math.abs(prev.targetWidthPx - next.targetWidthPx) < 3 &&
      Math.abs(prev.targetHeightPx - next.targetHeightPx) < 3
    ) {
      return;
    }
    this.lastEmittedVoid = next;
    this.callbacks.onUpperRightVoidChange(next);
  }

  private handleResize(): void {
    if (this.disposed || this.webglUnavailable) return;
    const w = Math.max(this.container.clientWidth || window.innerWidth, 1);
    const h = Math.max(this.container.clientHeight || window.innerHeight, 1);
    if (!this.userAdjustedCamera) {
      const pose = this.frameCameraPoseForViewport(this.currentPreset, w, h);
      this.camGoalPos = null;
      this.camGoalTarget = null;
      this.camera.position.copy(pose.pos);
      this.controls.target.copy(pose.target);
      this.controls.update();
      this.emitUpperRightVoid(w, h, pose.pos, pose.target);
    } else {
      const aspect = w / h;
      this.camera.fov =
        aspect < 1.0 ? THREE.MathUtils.clamp(33 + (1.0 - aspect) * 12, 33, 40) : 33;
      this.camera.aspect = aspect;
      if (this.camera.view && this.camera.view.enabled && this.camera.view.fullWidth > 0) {
        const scaledOffX = Math.round((this.camera.view.offsetX / this.camera.view.fullWidth) * w);
        const scaledOffY = Math.round((this.camera.view.offsetY / this.camera.view.fullHeight) * h);
        this.camera.setViewOffset(w, h, scaledOffX, scaledOffY, w, h);
      }
      this.camera.updateProjectionMatrix();
      this.emitUpperRightVoid(w, h, this.camera.position, this.controls.target);
    }
    this.renderer.setSize(w, h);
    this.requestRender();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  public requestRender(): void {
    if (this.disposed || this.webglUnavailable) return;
    const nowReq = performance.now();
    if (this.renderBusy) {
      if (nowReq - this.renderScheduledAtMs <= 1500) {
        this.renderDirty = true;
        return;
      }
      // Recover automatically if an OS/browser dropped a queued rAF or timer during sleep/backgrounding
      cancelAnimationFrame(this.frameId);
      window.clearTimeout(this.frameId);
      window.clearTimeout(this.powerSaveTimerId);
      this.powerSaveTimerId = 0;
      this.renderBusy = false;
    }
    this.renderBusy = true;
    this.renderScheduledAtMs = nowReq;

    const scheduleFrame = () => {
      if (this.disposed || this.webglUnavailable) {
        this.renderBusy = false;
        return;
      }
      this.frameId = requestAnimationFrame(() => {
        if (this.disposed || this.webglUnavailable) {
          this.renderBusy = false;
          return;
        }
        this.renderDirty = false;
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
        this.lastFrameTime = now;

        let keepAnimating = false;

        if (this.animations.length > 0) {
          if (this.powerSaveMode) {
            for (const anim of this.animations) {
              anim.obj.position.copy(anim.endPos);
              anim.obj.quaternion.copy(anim.origQuat);
            }
            this.animations = [];
          } else {
            const remaining: ActivePieceAnim[] = [];
            for (const anim of this.animations) {
              anim.elapsed += dt;
              const t = Math.min(1, anim.elapsed / anim.duration);
              const eased = 1 - Math.pow(1 - t, 3);
              anim.obj.position.lerpVectors(anim.startPos, anim.endPos, eased);
              anim.obj.position.y += Math.sin(t * Math.PI) * anim.arcHeight;
              if (anim.strikeLeanRad && anim.strikeLeanAxis) {
                // Subtle forward momentum lean peaking as the attacker sweeps through impact
                const leanAngle = Math.sin(Math.pow(t, 0.85) * Math.PI) * anim.strikeLeanRad;
                _captureQuat.setFromAxisAngle(anim.strikeLeanAxis, leanAngle);
                anim.obj.quaternion.copy(_captureQuat).multiply(anim.origQuat);
              }
              if (t < 1) {
                remaining.push(anim);
                keepAnimating = true;
              } else {
                anim.obj.position.copy(anim.endPos);
                anim.obj.quaternion.copy(anim.origQuat);
              }
            }
            this.animations = remaining;
          }
        }

        if (this.captureSweeps.length > 0) {
          if (this.powerSaveMode) {
            this.finalizeCaptureSweeps();
          } else {
            const remainingSweeps: CaptureSweepAnim[] = [];
            for (const sweep of this.captureSweeps) {
              sweep.elapsed += dt;
              if (sweep.elapsed < sweep.delay) {
                // Wait anchored on square until the attacking piece makes contact
                remainingSweeps.push(sweep);
                keepAnimating = true;
                continue;
              }
              const rawU = Math.min(1, (sweep.elapsed - sweep.delay) / sweep.duration);
              // Brisk push-off that smoothly decelerates as the piece settles into its graveyard slot
              const u = 1 - Math.pow(1 - rawU, 2.35);
              const invU = 1 - u;

              // Quadratic Bezier sweep across XZ from board square -> outward knock -> graveyard slot
              const x =
                invU * invU * sweep.startPos.x +
                2 * invU * u * sweep.controlPos.x +
                u * u * sweep.endPos.x;
              const z =
                invU * invU * sweep.startPos.z +
                2 * invU * u * sweep.controlPos.z +
                u * u * sweep.endPos.z;
              // Smooth elevation clearing the raised walnut board frame before descending to the table tray
              const baseY = THREE.MathUtils.lerp(sweep.startPos.y, sweep.endPos.y, u);
              const liftY = Math.sin(Math.pow(rawU, 0.78) * Math.PI) * sweep.peakLiftY;
              sweep.obj.position.set(x, baseY + liftY, z);

              // Tilt away from the strike and add a graceful mid-air yaw twist that resolves upright at touchdown
              const tiltAngle = Math.sin(Math.pow(rawU, 0.65) * Math.PI) * sweep.maxTiltRad;
              const yawAngle = Math.sin(rawU * Math.PI) * sweep.spinYawRad;
              _captureAxis.copy(sweep.tiltAxis);
              _captureQuat.setFromAxisAngle(_captureAxis, tiltAngle);
              _captureSpinQuat.setFromAxisAngle(_captureUp, yawAngle);
              sweep.obj.quaternion
                .copy(_captureQuat)
                .multiply(_captureSpinQuat)
                .multiply(sweep.origQuat);

              // Smoothly scale from board size (1.0) to graveyard tray scale (0.68)
              const scaleT = THREE.MathUtils.smoothstep(rawU, 0.16, 0.92);
              const s = THREE.MathUtils.lerp(1, sweep.targetScale, scaleT);
              sweep.obj.scale.setScalar(s);

              if (sweep.contactShadow) {
                sweep.contactShadow.visible = rawU <= 0.06 || rawU >= 0.94;
              }

              if (rawU < 1) {
                remainingSweeps.push(sweep);
                keepAnimating = true;
              } else {
                if (sweep.contactShadow) {
                  sweep.contactShadow.visible = true;
                }
                if (sweep.revealGraveyardMesh) {
                  sweep.revealGraveyardMesh.visible = true;
                }
                this.captureSweepGroup.remove(sweep.obj);
              }
            }
            this.captureSweeps = remainingSweeps;
          }
        }

        if (this.camGoalPos && this.camGoalTarget) {
          if (this.powerSaveMode) {
            this.camera.position.copy(this.camGoalPos);
            this.controls.target.copy(this.camGoalTarget);
            this.camGoalPos = null;
            this.camGoalTarget = null;
          } else {
            const lambda = 7.5;
            this.camera.position.x = THREE.MathUtils.damp(
              this.camera.position.x,
              this.camGoalPos.x,
              lambda,
              dt,
            );
            this.camera.position.y = THREE.MathUtils.damp(
              this.camera.position.y,
              this.camGoalPos.y,
              lambda,
              dt,
            );
            this.camera.position.z = THREE.MathUtils.damp(
              this.camera.position.z,
              this.camGoalPos.z,
              lambda,
              dt,
            );

            this.controls.target.x = THREE.MathUtils.damp(
              this.controls.target.x,
              this.camGoalTarget.x,
              lambda,
              dt,
            );
            this.controls.target.y = THREE.MathUtils.damp(
              this.controls.target.y,
              this.camGoalTarget.y,
              lambda,
              dt,
            );
            this.controls.target.z = THREE.MathUtils.damp(
              this.controls.target.z,
              this.camGoalTarget.z,
              lambda,
              dt,
            );

            if (
              this.camera.position.distanceTo(this.camGoalPos) < 0.04 &&
              this.controls.target.distanceTo(this.camGoalTarget) < 0.02
            ) {
              this.camera.position.copy(this.camGoalPos);
              this.controls.target.copy(this.camGoalTarget);
              this.camGoalPos = null;
              this.camGoalTarget = null;
            } else {
              keepAnimating = true;
            }
          }
        }

        if (this.arrowFadeActive) {
          this.arrowFadeElapsed += dt;
          const t = this.powerSaveMode
            ? 1
            : Math.min(1, this.arrowFadeElapsed / Math.max(0.05, this.arrowFadeDuration));
          const alphaScale = 1 - t * t * (3 - 2 * t);
          for (const child of this.arrowGroup.children) {
            const mesh = child as THREE.Mesh;
            const mat = mesh.material as THREE.Material & { opacity: number };
            const base =
              typeof mesh.userData.baseOpacity === 'number' ? mesh.userData.baseOpacity : 0.88;
            mat.opacity = Math.max(0, base * alphaScale);
          }
          if (t < 1) {
            keepAnimating = true;
          } else {
            this.arrowFadeActive = false;
            const doneCb = this.arrowFadeCompleteCb;
            this.arrowFadeCompleteCb = null;
            this.syncArrows([]);
            doneCb?.();
          }
        }

        if (this.treeSweepPhase === 'developing' && this.treeSweepMesh) {
          this.treeVisibleEdgesFloat += this.treeDevelopRateEdgesPerSec * dt;
          const maxAllowed = this.treeFinalized
            ? this.treeSweepTotalEdges
            : Math.max(1, this.treeSweepTotalEdges - 1);
          const vis = this.powerSaveMode
            ? maxAllowed
            : Math.min(maxAllowed, Math.max(1, Math.ceil(this.treeVisibleEdgesFloat)));
          this.treeSweepMesh.geometry.setDrawRange(0, vis * 6);
          (this.treeSweepMesh.material as THREE.LineBasicMaterial).opacity = 0.96;

          if (this.treeFinalized && vis >= this.treeSweepTotalEdges) {
            this.treeSweepPhase = 'holding';
            const devCb = this.treeDevelopedCb;
            this.treeDevelopedCb = null;
            devCb?.();

            if (this.treeHoldDurationSec > 0) {
              this.treeHoldTimer = window.setTimeout(() => {
                this.treeHoldTimer = 0;
                if (this.disposed || this.treeSweepPhase !== 'holding') return;
                this.treeSweepPhase = 'fading';
                this.treeFadeElapsed = 0;
                this.requestRender();
              }, Math.max(50, Math.round(this.treeHoldDurationSec * 1000)));
            }
          } else if (!this.powerSaveMode) {
            keepAnimating = true;
          }
        } else if (this.treeSweepPhase === 'fading' && this.treeSweepMesh) {
          this.treeFadeElapsed += dt;
          const ft = this.powerSaveMode
            ? 1
            : Math.min(1, this.treeFadeElapsed / Math.max(0.05, this.treeFadeDurationSec));
          const mat = this.treeSweepMesh.material as THREE.LineBasicMaterial;
          mat.opacity = Math.max(0, 0.96 * (1 - ft * ft * (3 - 2 * ft)));
          if (ft < 1) {
            keepAnimating = true;
          } else {
            const doneCb = this.treeSweepCompleteCb;
            this.stopSearchTreeThinLines();
            doneCb?.();
          }
        }

        if (this.activeSpeechHighlights.length > 0) {
          const pulse = this.powerSaveMode
            ? 0.65
            : 0.5 - 0.5 * Math.cos((this.speechPulseTime += dt) * 5.0);

          const setSetIntensity = (set: PieceMaterialSet, base: number, amp: number) => {
            const val = base + pulse * amp;
            (set.body as THREE.MeshStandardMaterial).emissiveIntensity = val;
            (set.collar as THREE.MeshStandardMaterial).emissiveIntensity = val * 0.9;
            set.groove.emissiveIntensity = val * 0.65;
          };

          setSetIntensity(this.whiteDangerMats, 0.09, 0.14);
          setSetIntensity(this.blackDangerMats, 0.13, 0.18);
          setSetIntensity(this.whiteAttackerMats, 0.07, 0.12);
          setSetIntensity(this.blackAttackerMats, 0.1, 0.15);

          this.speechDangerRingMat.opacity = 0.58 + pulse * 0.28;
          this.speechDangerDiscMat.opacity = 0.09 + pulse * 0.11;
          this.speechAttackerRingMat.opacity = 0.56 + pulse * 0.28;
          this.speechAttackerDiscMat.opacity = 0.08 + pulse * 0.1;

          const ringScale = this.powerSaveMode ? 1 : 1 + pulse * 0.075;
          for (const child of this.speechHighlightGroup.children) {
            if (child.userData.isSpeechRing) {
              child.scale.set(ringScale, ringScale, 1);
            }
          }

          for (const item of this.activeSpeechHighlights) {
            const entry = this.pieceMap.get(item.square);
            if (!entry) continue;
            const isMoving = this.animations.some((a) => a.obj === entry.group);
            if (!isMoving) {
              entry.group.position.y = this.powerSaveMode
                ? BOARD_TOP_Y
                : BOARD_TOP_Y + pulse * (item.role === 'danger' ? 0.048 : 0.034);
            }
          }

          if (!this.powerSaveMode) {
            keepAnimating = true;
          }
        }

        if (this.updateWildDog(dt)) {
          keepAnimating = true;
        }
        if (this.updateHamsterChase(dt)) {
          keepAnimating = true;
        }
        if (this.updateResignDecomposition(dt)) {
          keepAnimating = true;
        }
        if (this.updateNewMatchAntiEntropy(dt)) {
          keepAnimating = true;
        }
        if (this.updateBoardEntrance(dt)) {
          keepAnimating = true;
        }
        if (this.openingFlowchart?.update(dt, this.camera.quaternion)) {
          keepAnimating = true;
        }
        if (this.calcPureTree?.update(dt, this.camera.quaternion)) {
          keepAnimating = true;
        }

        if (this.controls.update()) {
          keepAnimating = true;
        }

        this.renderer.render(this.scene, this.camera);
        this.lastRenderAtMs = performance.now();

        const done = () => {
          if (this.disposed) return;
          this.renderBusy = false;
          if (this.renderDirty || keepAnimating) {
            this.requestRender();
          }
        };

        if (this.isSoftwareGl) {
          this.afterDraw(done);
        } else {
          done();
        }
      });
    };

    if (this.powerSaveMode && !this.isSoftwareGl) {
      const elapsedSinceLast = performance.now() - this.lastRenderAtMs;
      if (elapsedSinceLast < this.POWER_SAVE_FRAME_INTERVAL_MS) {
        const waitMs = Math.max(1, Math.ceil(this.POWER_SAVE_FRAME_INTERVAL_MS - elapsedSinceLast));
        this.powerSaveTimerId = window.setTimeout(() => {
          this.powerSaveTimerId = 0;
          scheduleFrame();
        }, waitMs);
        return;
      }
    }

    scheduleFrame();
  }

  public syncOpeningFlowchart(
    active: boolean,
    currentTimeSec: number,
    portraitRect: DOMRect | null,
    config?: { startSec?: number; density?: number },
  ): void {
    if (!this.openingFlowchart || this.webglUnavailable || !this.renderer) return;
    if (config && (config.startSec !== undefined || config.density !== undefined)) {
      this.openingFlowchart.setConfig(
        config.startSec ?? 4.65,
        config.density ?? 1.0,
      );
    }
    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    this.openingFlowchart.syncWithOpeningVideo(
      active,
      currentTimeSec,
      portraitRect,
      canvasRect,
      this.camera,
      BOARD_TOP_Y,
    );
    if (this.openingFlowchart.isActive()) {
      this.requestRender();
    }
  }

  public stopOpeningFlowchart(): void {
    if (!this.openingFlowchart) return;
    this.openingFlowchart.stopImmediately();
    this.requestRender();
  }

  public syncCalcPureTree(
    active: boolean,
    currentTimeSec: number,
    portraitRect: DOMRect | null,
    config?: { offsetX?: number; offsetY?: number; density?: number },
  ): void {
    if (!this.calcPureTree || this.webglUnavailable || !this.renderer) return;
    if (
      config &&
      (config.offsetX !== undefined || config.offsetY !== undefined || config.density !== undefined)
    ) {
      this.calcPureTree.setConfig(
        config.offsetX ?? 0,
        config.offsetY ?? 0,
        config.density ?? 1.0,
      );
    }
    const wasRunning = this.calcPureTree.isRunning();
    const canvasRect = this.renderer.domElement.getBoundingClientRect();
    this.calcPureTree.syncWithCalcPureVideo(
      active,
      currentTimeSec,
      portraitRect,
      canvasRect,
      this.camera,
      BOARD_TOP_Y,
    );
    if (wasRunning || this.calcPureTree.isRunning()) {
      this.requestRender();
    }
  }

  public stopCalcPureTree(): void {
    if (!this.calcPureTree) return;
    this.calcPureTree.stopImmediately();
    this.requestRender();
  }

  public isResignDecompositionActive(): boolean {
    return this.resignDecompositionActive;
  }

  public isResignDecompositionSettled(): boolean {
    return this.resignDecompositionSettled;
  }

  public isAntiEntropyActive(): boolean {
    return this.antiEntropyActive;
  }

  /**
   * Attaches a completion callback (and tighter vanish threshold / max duration) to an already-running
   * Resign decomposition so clicking "New Match" mid-fall finishes the decomposition seamlessly and
   * immediately chains into the Anti-Entropy re-assembly animation.
   */
  public attachResignDecompositionCompletion(options: ResignDecompositionOptions): void {
    if (this.webglUnavailable || this.disposed) return;
    if (!this.resignDecompositionActive || this.resignDecompositionSettled) {
      options.onComplete?.();
      return;
    }
    if (options.finishY !== undefined) {
      this.resignFinishY = options.finishY;
    }
    if (options.maxDurationSec !== undefined) {
      this.resignMaxDurationSec = options.maxDurationSec;
    }
    if (options.onComplete) {
      this.resignOnComplete = options.onComplete;
    }
    this.requestRender();
  }

  /**
   * Snapshots the world coordinates, types, colors, and graveyard status of every disordered on-board
   * figure and every lost captured figure from the ongoing match so Anti-Entropy can pull every single
   * lost or displaced piece out of disorder back onto its exact home starting square.
   */
  public captureDisorderedPieceOrigins(): void {
    const origins: DisorderedPieceOrigin[] = [];
    for (const [sq, entry] of this.pieceMap.entries()) {
      squareToWorld(sq, _tmpVec);
      origins.push({
        color: entry.color,
        type: entry.type,
        x: _tmpVec.x,
        z: _tmpVec.z,
        wasCaptured: false,
        used: false,
      });
    }
    for (const child of this.capturedGroup.children) {
      const grp = child as THREE.Group;
      const ud = grp.userData as { capturedType?: PieceType; capturedColor?: PieceColor } | undefined;
      if (ud?.capturedType && ud?.capturedColor) {
        origins.push({
          color: ud.capturedColor,
          type: ud.capturedType,
          x: grp.position.x,
          z: grp.position.z,
          wasCaptured: true,
          used: false,
        });
      }
    }
    if (origins.length > 0) {
      this.disorderedPieceOriginPool = origins;
    }
  }

  /**
   * Decomposes all 64 marquetry squares and chess figures in an outward travelling radial wave:
   * - Starts at the 4 middle squares (d4, e4, d5, e5), rippling outward ring-by-ring and falling
   *   slowly downward under dreamlike damped gravity.
   * - Chess figures ride their square's wave undulation and detach right after their square,
   *   succeeding downward in the same wavy progression, followed by the outer walnut border & graveyard.
   */
  private setBoardAssemblyOffsetY(offsetY: number): void {
    this.boardGroup.position.y = offsetY;
    this.coordGroup.position.y = offsetY;
    this.overlayGroup.position.y = offsetY;
    this.pieceGroup.position.y = offsetY;
    this.capturedGroup.position.y = offsetY;
    this.captureSweepGroup.position.y = offsetY;
    this.treeLineGroup.position.y = offsetY;
    this.arrowGroup.position.y = offsetY;
  }

  /**
   * Smoothly glides the newly restored board, coordinates, and starting pieces into place
   * after a New Match decomposition transition completes.
   */
  public triggerBoardEntranceSettle(): void {
    if (this.webglUnavailable || this.disposed) return;
    if (this.powerSaveMode) {
      this.boardEntranceActive = false;
      this.setBoardAssemblyOffsetY(0);
      this.requestRender();
      return;
    }
    this.boardEntranceActive = true;
    this.boardEntranceElapsed = 0;
    this.setBoardAssemblyOffsetY(-0.62);
    this.requestRender();
  }

  private updateBoardEntrance(dt: number): boolean {
    if (!this.boardEntranceActive) return false;
    this.boardEntranceElapsed += dt;
    const k = Math.min(1, this.boardEntranceElapsed / Math.max(0.08, this.boardEntranceDuration));
    if (k >= 1) {
      this.boardEntranceActive = false;
      this.setBoardAssemblyOffsetY(0);
      return false;
    }
    const easeOut = 1 - Math.pow(1 - k, 3);
    this.setBoardAssemblyOffsetY(-0.62 * (1 - easeOut));
    return true;
  }

  public triggerResignDecomposition(options?: ResignDecompositionOptions): void {
    if (this.webglUnavailable || this.disposed) return;

    // Reset any prior decomposition, anti-entropy reassembly, or entrance glide first so rest transforms are pristine before snapshotting
    if (this.antiEntropyActive) {
      this.resetAntiEntropyReassembly();
    }
    if (this.resignDecompositionActive) {
      this.resetResignDecomposition();
    }
    if (this.boardEntranceActive) {
      this.boardEntranceActive = false;
      this.setBoardAssemblyOffsetY(0);
    }

    this.resignOnComplete = options?.onComplete ?? null;
    this.resignFinishY = options?.finishY ?? -18.5;
    this.resignMaxDurationSec = options?.maxDurationSec ?? Infinity;

    if (this.dragOriginSquare) {
      this.cancelActiveDrag(true);
    }
    this.stopCalculationPreview(false);
    this.stopSearchTreeThinLines();
    if (this.wildDogPhase !== 'idle') {
      this.stopWildDogRun(true);
    }
    if (this.hamsterActive) {
      this.stopHamsterChase();
    }
    this.stopOpeningFlowchart();
    this.stopCalcPureTree();

    // Settle any in-flight piece slides or capture sweeps cleanly onto their squares
    for (const anim of this.animations) {
      anim.obj.position.copy(anim.endPos);
      anim.obj.quaternion.copy(anim.origQuat);
    }
    this.animations = [];
    this.finalizeCaptureSweeps();

    // Snapshot every displaced on-board figure and lost graveyard figure before they fall into entropy
    this.captureDisorderedPieceOrigins();

    // Hide flat 2D rings, plates, legal markers, speech halos, and suggestion arrows so nothing floats in empty space
    this.hoverRing.visible = false;
    this.selectedRing.visible = false;
    this.checkRing.visible = false;
    this.lastFromPlate.visible = false;
    this.lastToPlate.visible = false;
    while (this.legalMarkerGroup.children.length > 0) {
      this.legalMarkerGroup.remove(this.legalMarkerGroup.children[0]);
    }
    this.syncSpeechHighlights([]);
    this.syncArrows([]);

    // Open the hollow void beneath the 64 marquetry tiles while keeping the beveled outer walnut chassis intact
    if (this.recessBedMesh) this.recessBedMesh.visible = false;
    if (this.contactPlaneMesh) this.contactPlaneMesh.visible = false;
    if (this.tableMesh) this.tableMesh.visible = false;

    this.resignFallingFigures = [];
    this.resignFallingCoords = [];

    const findContactShadow = (grp: THREE.Group): THREE.Object3D | null => {
      for (const child of grp.children) {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && mesh.material === this.pieceContactShadowMat) {
          return mesh;
        }
      }
      return null;
    };

    // 1. On-board chess figures matched to their exact square's radial wave & succeeding their square by +0.13s,
    //    launching outward sideways into all 360° directions while pulled down by gravity
    let onBoardIdx = 0;
    for (const [sq, entry] of this.pieceMap.entries()) {
      const tileRec = this.boardTileBySquare.get(sq);
      const grp = entry.group;
      squareToWorld(sq, _tmpVec);
      grp.position.set(_tmpVec.x, BOARD_TOP_Y, _tmpVec.z);
      const radialDist = tileRec ? tileRec.radialDist : Math.hypot(_tmpVec.x, _tmpVec.z);
      const radialNorm = tileRec ? tileRec.radialNorm : 0.5;
      const angle = tileRec ? tileRec.angle : Math.atan2(_tmpVec.z, _tmpVec.x);
      const tileDelay = tileRec ? tileRec.releaseDelay : 1.0;
      const phaseSeed =
        ((sq.charCodeAt(0) * 31 + sq.charCodeAt(1) * 17) % 97) / 97;
      const dirSeed =
        ((sq.charCodeAt(0) * 53 + sq.charCodeAt(1) * 41 + onBoardIdx * 29) % 101) / 101;
      // Combine radial outward angle with broad omnidirectional angular spread so pieces scatter across all 360° directions
      const scatterAngle =
        angle + (dirSeed - 0.5) * 1.85 + (onBoardIdx % 2 === 0 ? 0.28 : -0.28);
      this.resignFallingFigures.push({
        group: grp,
        contactShadow: findContactShadow(grp),
        restPos: grp.position.clone(),
        restQuat: grp.quaternion.clone(),
        radialDist,
        radialNorm,
        angle,
        waveAxisX: -Math.sin(angle),
        waveAxisZ: Math.cos(angle),
        sideDirX: Math.cos(scatterAngle),
        sideDirZ: Math.sin(scatterAngle),
        sideSpeed: 2.65 + dirSeed * 3.15 + radialNorm * 0.75,
        sideImpulse: 0.85 + phaseSeed * 0.75,
        loftVelY: 0.22 + dirSeed * 0.42,
        tileReleaseDelay: tileDelay,
        releaseDelay: tileDelay + 0.13 + phaseSeed * 0.04,
        swayPhase: phaseSeed * Math.PI * 2,
        swayAmpX: 0.12 + phaseSeed * 0.14,
        swayAmpZ: 0.12 + (1 - phaseSeed) * 0.14,
        tumbleVelX: ((phaseSeed - 0.5) * 2) * 1.08,
        tumbleVelY: (((phaseSeed * 1.7) % 1) - 0.5) * 0.95,
        tumbleVelZ: ((((phaseSeed * 2.3) % 1) - 0.5) * 2) * 1.08,
      });
      onBoardIdx++;
    }

    // 2. Captured graveyard figures on the outer table tray succeed right after the outer rim wave passes
    let capIdx = 0;
    for (const child of this.capturedGroup.children) {
      const grp = child as THREE.Group;
      if (!grp.visible) continue;
      const radialDist = Math.max(4.8, Math.hypot(grp.position.x, grp.position.z));
      const angle = Math.atan2(grp.position.z, grp.position.x);
      const phaseSeed = ((capIdx * 37 + 13) % 89) / 89;
      const dirSeed = ((capIdx * 61 + 23) % 97) / 97;
      const scatterAngle = angle + (dirSeed - 0.5) * 1.45;
      const tileDelay = 2.34 + Math.min(0.45, (radialDist - 4.8) * 0.22) + phaseSeed * 0.08;
      this.resignFallingFigures.push({
        group: grp,
        contactShadow: findContactShadow(grp),
        restPos: grp.position.clone(),
        restQuat: grp.quaternion.clone(),
        radialDist,
        radialNorm: 1,
        angle,
        waveAxisX: -Math.sin(angle),
        waveAxisZ: Math.cos(angle),
        sideDirX: Math.cos(scatterAngle),
        sideDirZ: Math.sin(scatterAngle),
        sideSpeed: 3.05 + dirSeed * 2.85,
        sideImpulse: 0.95 + phaseSeed * 0.7,
        loftVelY: 0.24 + phaseSeed * 0.36,
        tileReleaseDelay: tileDelay,
        releaseDelay: tileDelay + 0.06,
        swayPhase: phaseSeed * Math.PI * 2,
        swayAmpX: 0.14,
        swayAmpZ: 0.14,
        tumbleVelX: (phaseSeed - 0.5) * 1.45,
        tumbleVelY: (0.5 - phaseSeed) * 0.95,
        tumbleVelZ: ((phaseSeed * 1.9) % 1 - 0.5) * 1.45,
      });
      capIdx++;
    }

    // 3. Board coordinates (A-H x 2, 1-8 x 2) activate 3D glyph thickness and detach separately
    //    from the walnut rim in radial wave order, scattering sideways into all directions while pulled by gravity
    if (this.coordGroup.visible && this.coordGroup.children.length > 0) {
      for (const mat of this.coordMaterials) {
        mat.depthWrite = true;
        mat.alphaTest = 0.13;
      }
      const minCoordR = Math.hypot(0.5, 4.22); // ~4.250
      const maxCoordR = Math.hypot(3.5, 4.22); // ~5.483
      let cIdx = 0;
      for (const child of this.coordGroup.children) {
        const mesh = child as THREE.Mesh;
        mesh.visible = true;
        mesh.geometry.setDrawRange(0, 36);
        const rx = mesh.position.x;
        const rz = mesh.position.z;
        const radialDist = Math.hypot(rx, rz);
        const radialNorm = THREE.MathUtils.clamp(
          (radialDist - minCoordR) / Math.max(0.01, maxCoordR - minCoordR),
          0,
          1,
        );
        const angle = Math.atan2(rz, rx);
        const phaseSeed = ((cIdx * 43 + 19) % 97) / 97;
        const dirSeed = ((cIdx * 67 + 11) % 89) / 89;
        const scatterAngle = angle + (dirSeed - 0.5) * 1.25;
        // Center coordinates pop free starting at 1.78s (ahead of the heavy frame drop at 2.34s),
        // fanning out to the 4 outer corners at ~2.52s
        const releaseDelay = 1.78 + radialNorm * 0.67 + phaseSeed * 0.08;
        const signX = (cIdx * 7) % 2 === 0 ? 1 : -1;
        const signZ = (cIdx * 11) % 2 === 0 ? 1 : -1;
        this.resignFallingCoords.push({
          mesh,
          restPos: mesh.position.clone(),
          restQuat: mesh.quaternion.clone(),
          radialDist,
          radialNorm,
          angle,
          waveAxisX: -Math.sin(angle),
          waveAxisZ: Math.cos(angle),
          sideDirX: Math.cos(scatterAngle),
          sideDirZ: Math.sin(scatterAngle),
          sideSpeed: 3.15 + dirSeed * 3.1 + radialNorm * 0.75,
          sideImpulse: 1.05 + phaseSeed * 0.85,
          releaseDelay,
          detached: false,
          detachPos: mesh.position.clone(),
          detachQuat: mesh.quaternion.clone(),
          popVelY: 0.64 + phaseSeed * 0.36,
          swayPhase: phaseSeed * Math.PI * 2,
          swayAmpX: 0.16 + phaseSeed * 0.14,
          swayAmpZ: 0.16 + (1 - phaseSeed) * 0.14,
          tumbleVelX: signX * (2.05 + phaseSeed * 1.55),
          tumbleVelY: (((phaseSeed * 2.7) % 1) - 0.5) * 2.7,
          tumbleVelZ: signZ * (1.95 + (1 - phaseSeed) * 1.55),
        });
        cIdx++;
      }
    }

    // Give the heavy walnut frame a distinct lateral drift azimuth each dissolve so it glides sideways while falling
    const frameAzimuth = ((this.pieceMap.size * 1.93 + capIdx * 2.41) % (Math.PI * 2));
    this.resignFrameSideX = Math.cos(frameAzimuth);
    this.resignFrameSideZ = Math.sin(frameAzimuth);

    this.resignDecompositionActive = true;
    this.resignDecompositionSettled = false;
    this.resignDecompositionElapsed = 0;
    this.requestRender();
  }

  /**
   * Restores all 64 marquetry squares, under-board walnut chassis, table, coordinates, and figures
   * back to their intact resting state for a new match, undo, replay, or loaded position.
   */
  public resetResignDecomposition(): void {
    const wasActive =
      this.resignDecompositionActive ||
      this.resignFallingFigures.length > 0 ||
      this.resignFallingCoords.length > 0;
    this.resignDecompositionActive = false;
    this.resignDecompositionSettled = false;
    this.resignDecompositionElapsed = 0;
    this.resignOnComplete = null;
    this.resignFinishY = -18.5;
    this.resignMaxDurationSec = Infinity;
    if (this.boardEntranceActive) {
      this.boardEntranceActive = false;
    }
    this.setBoardAssemblyOffsetY(0);
    if (!wasActive || this.webglUnavailable) return;

    for (const tile of this.boardSquareTiles) {
      tile.mesh.visible = true;
      tile.mesh.position.copy(tile.restPos);
      tile.mesh.quaternion.copy(tile.restQuat);
    }

    if (this.tableMesh) {
      this.tableMesh.visible = true;
      this.tableMesh.position.y = TABLE_MESH_CENTER_Y;
    }
    if (this.contactPlaneMesh) {
      this.contactPlaneMesh.visible = true;
      this.contactPlaneMesh.position.y = TABLE_SURFACE_Y;
    }
    if (this.recessBedMesh) {
      this.recessBedMesh.visible = true;
      this.recessBedMesh.position.y = 0.0475;
    }
    if (this.mainSlabMesh) {
      this.mainSlabMesh.visible = true;
      this.mainSlabMesh.position.set(0, this.mainSlabRestY, 0);
      this.mainSlabMesh.quaternion.identity();
    }
    if (this.frameRimMesh) {
      this.frameRimMesh.visible = true;
      this.frameRimMesh.position.set(0, this.frameRimRestY, 0);
      this.frameRimMesh.quaternion.identity();
    }
    this.coordGroup.position.set(0, 0, 0);
    this.coordGroup.quaternion.identity();
    this.coordGroup.visible = this.latestSyncedState?.showCoordinates ?? true;

    for (const coord of this.resignFallingCoords) {
      coord.mesh.visible = true;
      coord.mesh.position.copy(coord.restPos);
      coord.mesh.quaternion.copy(coord.restQuat);
      coord.mesh.geometry.setDrawRange(0, 6);
    }
    this.resignFallingCoords = [];
    for (const mat of this.coordMaterials) {
      mat.depthWrite = false;
      mat.alphaTest = 0.004;
    }

    for (const fig of this.resignFallingFigures) {
      fig.group.visible = true;
      fig.group.position.copy(fig.restPos);
      fig.group.quaternion.copy(fig.restQuat);
      if (fig.contactShadow) {
        fig.contactShadow.visible = true;
      }
    }
    this.resignFallingFigures = [];

    // Force next syncState / applyVisualState to re-verify piece placements and overlays cleanly
    this.lastPiecesBoardKey = '';
    if (this.latestSyncedState) {
      this.applyVisualState(this.latestSyncedState, null);
    } else {
      this.requestRender();
    }
  }

  private updateResignDecomposition(dt: number): boolean {
    if (!this.resignDecompositionActive || this.resignDecompositionSettled) {
      return false;
    }

    this.resignDecompositionElapsed += dt;
    const t = this.resignDecompositionElapsed;
    const omega = 4.3;
    const waveK = 1.55;
    const envIn = THREE.MathUtils.smoothstep(t, 0, 0.26);
    const vanishY = this.resignFinishY;
    let anyVisible = false;

    // 1. Update all 64 marquetry squares (rippling outward from center d4/e4/d5/e5, then falling slowly by gravity)
    const gTile = 2.35;
    const dragTile = 0.52;
    const vTermTile = gTile / dragTile; // ~4.52 units/s graceful slow descent

    for (let i = 0; i < this.boardSquareTiles.length; i++) {
      const tile = this.boardSquareTiles[i];
      if (!tile.mesh.visible) continue;

      const amp = 0.135 * (0.65 + 0.35 * tile.radialNorm);
      if (t <= tile.releaseDelay) {
        anyVisible = true;
        const arg = omega * t - waveK * tile.radialDist;
        const waveY = amp * envIn * Math.sin(arg);
        const slopeAngle = -waveK * 0.115 * envIn * Math.cos(arg);
        tile.mesh.position.set(tile.restPos.x, tile.restPos.y + waveY, tile.restPos.z);
        _resignWaveAxis.set(tile.waveAxisX, 0, tile.waveAxisZ);
        _resignWaveQuat.setFromAxisAngle(_resignWaveAxis, slopeAngle);
        tile.mesh.quaternion.copy(_resignWaveQuat).multiply(tile.restQuat);
      } else {
        const tau = t - tile.releaseDelay;
        const arg0 = omega * tile.releaseDelay - waveK * tile.radialDist;
        const y0 = amp * Math.sin(arg0);
        const vy0 = Math.min(0.32, amp * omega * Math.cos(arg0)) + tile.loftVelY;
        const slope0 = -waveK * 0.115 * Math.cos(arg0);
        const flutterRamp = THREE.MathUtils.smoothstep(tau, 0, 0.65);

        const dy =
          y0 +
          ((vy0 + vTermTile) / dragTile) * (1 - Math.exp(-dragTile * tau)) -
          vTermTile * tau +
          0.065 * Math.sin(2.5 * tau + tile.swayPhase) * flutterRamp;
        const nextY = tile.restPos.y + dy;
        if (nextY < vanishY) {
          tile.mesh.visible = false;
          continue;
        }
        anyVisible = true;

        // Strong 360-degree sideways scatter into all directions combined with downward gravity arc
        const lateralOut =
          tile.sideImpulse * (1 - Math.exp(-1.35 * tau)) +
          tile.sideSpeed * tau * THREE.MathUtils.smoothstep(tau, 0, 0.58);
        const swirlDrift =
          0.52 *
          tau *
          THREE.MathUtils.smoothstep(tau, 0, 0.92) *
          Math.sin(tile.swayPhase - tile.angle);
        const dx =
          tile.sideDirX * lateralOut +
          tile.waveAxisX * swirlDrift +
          tile.swayAmpX * Math.sin(2.1 * tau + tile.swayPhase) * flutterRamp;
        const dz =
          tile.sideDirZ * lateralOut +
          tile.waveAxisZ * swirlDrift +
          tile.swayAmpZ * Math.cos(1.9 * tau + tile.swayPhase * 1.3) * flutterRamp;
        tile.mesh.position.set(tile.restPos.x + dx, nextY, tile.restPos.z + dz);

        _resignWaveAxis.set(tile.waveAxisX, 0, tile.waveAxisZ);
        _resignWaveQuat.setFromAxisAngle(_resignWaveAxis, slope0);
        // Progressive rotational entropy: slow wave pitch blossoms into 3D multi-axis block tumble
        const tumbleEnv =
          tau * THREE.MathUtils.smoothstep(tau, 0, 0.45) * (1 + 0.16 * Math.min(2.4, tau));
        _resignEuler.set(
          tile.tumbleVelX * tumbleEnv,
          tile.tumbleVelY * tumbleEnv,
          tile.tumbleVelZ * tumbleEnv,
        );
        _resignTumbleQuat.setFromEuler(_resignEuler);
        tile.mesh.quaternion
          .copy(_resignTumbleQuat)
          .multiply(_resignWaveQuat)
          .multiply(tile.restQuat);
      }
    }

    // 2. Update chess figures (ride their square's wave crest, then disperse sideways in all directions & downward by gravity)
    const gFig = 2.18;
    const dragFig = 0.5;
    const vTermFig = gFig / dragFig; // ~4.36 units/s

    for (let i = 0; i < this.resignFallingFigures.length; i++) {
      const fig = this.resignFallingFigures[i];
      if (!fig.group.visible) continue;

      if (fig.contactShadow && t > fig.tileReleaseDelay) {
        fig.contactShadow.visible = false;
      }

      const amp = 0.135 * (0.65 + 0.35 * fig.radialNorm);
      if (t <= fig.releaseDelay) {
        anyVisible = true;
        const arg = omega * t - waveK * fig.radialDist;
        const waveY = amp * envIn * Math.sin(arg);
        const slopeAngle = -waveK * 0.095 * envIn * Math.cos(arg);
        fig.group.position.set(fig.restPos.x, fig.restPos.y + waveY, fig.restPos.z);
        _resignWaveAxis.set(fig.waveAxisX, 0, fig.waveAxisZ);
        _resignWaveQuat.setFromAxisAngle(_resignWaveAxis, slopeAngle);
        fig.group.quaternion.copy(_resignWaveQuat).multiply(fig.restQuat);
      } else {
        const tau = t - fig.releaseDelay;
        const arg0 = omega * fig.releaseDelay - waveK * fig.radialDist;
        const y0 = amp * Math.sin(arg0);
        const vy0 = Math.min(0.3, amp * omega * Math.cos(arg0)) + fig.loftVelY;
        const slope0 = -waveK * 0.095 * Math.cos(arg0);
        const flutterRamp = THREE.MathUtils.smoothstep(tau, 0, 0.7);

        const dy =
          y0 +
          ((vy0 + vTermFig) / dragFig) * (1 - Math.exp(-dragFig * tau)) -
          vTermFig * tau +
          0.07 * Math.sin(2.3 * tau + fig.swayPhase) * flutterRamp;
        const nextY = fig.restPos.y + dy;
        if (nextY < vanishY) {
          fig.group.visible = false;
          continue;
        }
        anyVisible = true;

        const lateralOut =
          fig.sideImpulse * (1 - Math.exp(-1.28 * tau)) +
          fig.sideSpeed * tau * THREE.MathUtils.smoothstep(tau, 0, 0.56);
        const swirlDrift =
          0.46 *
          tau *
          THREE.MathUtils.smoothstep(tau, 0, 0.95) *
          Math.cos(fig.swayPhase + fig.angle);
        const dx =
          fig.sideDirX * lateralOut +
          fig.waveAxisX * swirlDrift +
          fig.swayAmpX * Math.sin(1.95 * tau + fig.swayPhase) * flutterRamp;
        const dz =
          fig.sideDirZ * lateralOut +
          fig.waveAxisZ * swirlDrift +
          fig.swayAmpZ * Math.cos(1.75 * tau + fig.swayPhase * 1.25) * flutterRamp;
        fig.group.position.set(fig.restPos.x + dx, nextY, fig.restPos.z + dz);

        _resignWaveAxis.set(fig.waveAxisX, 0, fig.waveAxisZ);
        _resignWaveQuat.setFromAxisAngle(_resignWaveAxis, slope0);
        const tumbleEnv =
          tau * THREE.MathUtils.smoothstep(tau, 0, 0.48) * (1 + 0.18 * Math.min(2.4, tau));
        _resignEuler.set(
          fig.tumbleVelX * tumbleEnv * 1.4,
          fig.tumbleVelY * tumbleEnv * 1.4,
          fig.tumbleVelZ * tumbleEnv * 1.4,
        );
        _resignTumbleQuat.setFromEuler(_resignEuler);
        fig.group.quaternion
          .copy(_resignTumbleQuat)
          .multiply(_resignWaveQuat)
          .multiply(fig.restQuat);
      }
    }

    // 3. Thick surrounding walnut frame (mainSlab + frameRim ONLY) pivots rigidly around (0, BOARD_TOP_Y, 0)
    //    while the 32 board coordinates detach separately off its rim!
    const frameRelease = 2.34;
    const frameRadial = 4.35;
    let framePivotX = 0;
    let framePivotY = BOARD_TOP_Y;
    let framePivotZ = 0;
    _resignWaveQuat.identity();

    const applyRigidFrameTransform = (
      pivotX: number,
      pivotY: number,
      pivotZ: number,
      quat: THREE.Quaternion,
    ) => {
      if (this.mainSlabMesh) {
        _resignPivotOffset
          .set(0, this.mainSlabRestY - BOARD_TOP_Y, 0)
          .applyQuaternion(quat);
        this.mainSlabMesh.position.set(
          pivotX + _resignPivotOffset.x,
          pivotY + _resignPivotOffset.y,
          pivotZ + _resignPivotOffset.z,
        );
        this.mainSlabMesh.quaternion.copy(quat);
      }
      if (this.frameRimMesh) {
        _resignPivotOffset
          .set(0, this.frameRimRestY - BOARD_TOP_Y, 0)
          .applyQuaternion(quat);
        this.frameRimMesh.position.set(
          pivotX + _resignPivotOffset.x,
          pivotY + _resignPivotOffset.y,
          pivotZ + _resignPivotOffset.z,
        );
        this.frameRimMesh.quaternion.copy(quat);
      }
    };

    if (t <= frameRelease) {
      const waveEnv = THREE.MathUtils.smoothstep(t, 1.05, 1.95);
      const arg = omega * t - waveK * frameRadial;
      const waveY = 0.09 * waveEnv * Math.sin(arg);
      const tiltX = 0.036 * waveEnv * Math.sin(arg * 0.9);
      const tiltZ = 0.036 * waveEnv * Math.cos(arg * 0.85);
      _resignEuler.set(tiltX, 0, tiltZ);
      _resignWaveQuat.setFromEuler(_resignEuler);
      framePivotX = 0;
      framePivotY = BOARD_TOP_Y + waveY;
      framePivotZ = 0;
      if (this.mainSlabMesh && this.mainSlabMesh.visible) {
        anyVisible = true;
        applyRigidFrameTransform(framePivotX, framePivotY, framePivotZ, _resignWaveQuat);
      }
    } else {
      const tau = t - frameRelease;
      const arg0 = omega * frameRelease - waveK * frameRadial;
      const y0 = 0.09 * Math.sin(arg0);
      const vy0 = Math.min(0.2, 0.09 * omega * Math.cos(arg0));
      const dy =
        y0 +
        ((vy0 + vTermTile) / dragTile) * (1 - Math.exp(-dragTile * tau)) -
        vTermTile * tau;
      const tumbleEnv = tau * THREE.MathUtils.smoothstep(tau, 0, 0.65);
      const rx = 0.036 * Math.sin(arg0 * 0.9) + 0.48 * tumbleEnv;
      const ry = -0.32 * tumbleEnv;
      const rz = 0.036 * Math.cos(arg0 * 0.85) - 0.39 * tumbleEnv;
      const frameSideOut =
        0.55 * (1 - Math.exp(-1.05 * tau)) +
        1.65 * tau * THREE.MathUtils.smoothstep(tau, 0, 0.72);
      const driftX =
        this.resignFrameSideX * frameSideOut +
        0.16 * Math.sin(1.2 * tau) * THREE.MathUtils.smoothstep(tau, 0, 0.9);
      const driftZ =
        this.resignFrameSideZ * frameSideOut -
        0.14 * Math.sin(0.95 * tau) * THREE.MathUtils.smoothstep(tau, 0, 0.9);
      _resignEuler.set(rx, ry, rz);
      _resignWaveQuat.setFromEuler(_resignEuler);
      framePivotX = driftX;
      framePivotY = BOARD_TOP_Y + dy;
      framePivotZ = driftZ;

      if (this.mainSlabMesh && this.mainSlabMesh.visible) {
        if (framePivotY < vanishY) {
          this.mainSlabMesh.visible = false;
          if (this.frameRimMesh) this.frameRimMesh.visible = false;
        } else {
          anyVisible = true;
          applyRigidFrameTransform(framePivotX, framePivotY, framePivotZ, _resignWaveQuat);
        }
      }
    }

    // 4. Update all 32 board coordinates (ride the walnut rim until their radial releaseDelay,
    //    then pop out of their carved grooves and scatter sideways in all directions while pulled by gravity!)
    const gCoord = 1.48;
    const dragCoord = 0.86;
    const vTermCoord = gCoord / dragCoord; // ~1.72 u/s buoyant flutter (much lighter than 4.52 u/s frame!)

    for (let i = 0; i < this.resignFallingCoords.length; i++) {
      const coord = this.resignFallingCoords[i];
      if (!coord.mesh.visible) continue;

      if (t <= coord.releaseDelay) {
        anyVisible = true;
        // Ride the heaving/tilting walnut frame, with a subtle loosen-in-groove rattle in the final 0.14s
        const rattleEnv = THREE.MathUtils.smoothstep(t, coord.releaseDelay - 0.14, coord.releaseDelay);
        const rattleLift = rattleEnv * 0.024 * Math.abs(Math.sin(t * 36 + coord.swayPhase));
        _resignPivotOffset
          .set(
            coord.restPos.x,
            coord.restPos.y - BOARD_TOP_Y + rattleLift,
            coord.restPos.z,
          )
          .applyQuaternion(_resignWaveQuat);
        coord.mesh.position.set(
          framePivotX + _resignPivotOffset.x,
          framePivotY + _resignPivotOffset.y,
          framePivotZ + _resignPivotOffset.z,
        );
        coord.mesh.quaternion.copy(_resignWaveQuat).multiply(coord.restQuat);
      } else {
        if (!coord.detached) {
          coord.detached = true;
          _resignPivotOffset
            .set(coord.restPos.x, coord.restPos.y - BOARD_TOP_Y + 0.024, coord.restPos.z)
            .applyQuaternion(_resignWaveQuat);
          coord.detachPos.set(
            framePivotX + _resignPivotOffset.x,
            framePivotY + _resignPivotOffset.y,
            framePivotZ + _resignPivotOffset.z,
          );
          coord.detachQuat.copy(_resignWaveQuat).multiply(coord.restQuat);
        }

        const tau = t - coord.releaseDelay;
        const flutterRamp = THREE.MathUtils.smoothstep(tau, 0, 0.45);
        // Buoyant upward pop & mid-air separation for the first ~0.9s while the heavy frame sinks away beneath,
        // followed by smooth C1 gravitational pull downward out of the viewport
        const latePull = 2.85 * Math.pow(Math.max(0, tau - 0.85), 2);
        const dy =
          ((coord.popVelY + vTermCoord) / dragCoord) * (1 - Math.exp(-dragCoord * tau)) -
          vTermCoord * tau -
          latePull +
          0.09 * Math.sin(3.4 * tau + coord.swayPhase) * flutterRamp;

        const nextY = coord.detachPos.y + dy;
        if (nextY < vanishY) {
          coord.mesh.visible = false;
          continue;
        }
        anyVisible = true;

        const lateralOut =
          coord.sideImpulse * (1 - Math.exp(-1.4 * tau)) +
          coord.sideSpeed * tau * THREE.MathUtils.smoothstep(tau, 0, 0.55);
        const swirlDrift =
          0.62 *
          tau *
          THREE.MathUtils.smoothstep(tau, 0, 0.88) *
          Math.sin(coord.swayPhase * 1.4 - coord.angle);
        const dx =
          coord.sideDirX * lateralOut +
          coord.waveAxisX * swirlDrift +
          coord.swayAmpX * Math.sin(2.9 * tau + coord.swayPhase) * flutterRamp;
        const dz =
          coord.sideDirZ * lateralOut +
          coord.waveAxisZ * swirlDrift +
          coord.swayAmpZ * Math.cos(2.6 * tau + coord.swayPhase * 1.2) * flutterRamp;

        coord.mesh.position.set(coord.detachPos.x + dx, nextY, coord.detachPos.z + dz);

        const tumbleEnv =
          tau * THREE.MathUtils.smoothstep(tau, 0, 0.28) * (1 + 0.14 * Math.min(2.2, tau));
        _resignEuler.set(
          coord.tumbleVelX * tumbleEnv,
          coord.tumbleVelY * tumbleEnv,
          coord.tumbleVelZ * tumbleEnv,
        );
        _resignTumbleQuat.setFromEuler(_resignEuler);
        coord.mesh.quaternion.copy(_resignTumbleQuat).multiply(coord.detachQuat);
      }
    }

    if (!anyVisible || t >= this.resignMaxDurationSec) {
      this.resignDecompositionSettled = true;
      const doneCb = this.resignOnComplete;
      this.resignOnComplete = null;
      doneCb?.();
      return false;
    }
    return true;
  }

  /**
   * Anti-Entropy "New Match" Re-Assembly Animation:
   * Starting from a totally disordered, fallen, scrambled state in the void, self-assembles the board
   * in strict backwards order:
   *   1. Thick beveled walnut frame rises & untumbles onto (0, BOARD_TOP_Y, 0) first.
   *   2. 32 volumetric 3D coordinates swirl up and click into their carved rim grooves (outer corners A,H,1,8 -> center D,E,4,5).
   *   3. 64 thick marquetry squares sweep inward from the 4 outer corners ring-by-ring in a reverse centripetal wave,
   *      sealing the 4 middle squares (d4, e4, d5, e5) last and restoring the table & recess bed underneath.
   *   4. All 32 play-ready pieces (pulling every lost graveyard piece and disordered board piece out of chaos)
   *      soar upward, untumble upright mid-air, and touch down onto their exact home starting squares
   *      strictly after each destination square has locked into place.
   */
  public triggerNewMatchAntiEntropy(options?: AntiEntropyOptions): void {
    if (this.webglUnavailable || this.disposed) return;

    // Preserve any snapshotted disordered piece origins before resetting active animations
    if (
      this.disorderedPieceOriginPool.length === 0 &&
      !this.resignDecompositionActive &&
      !this.antiEntropyActive
    ) {
      this.captureDisorderedPieceOrigins();
    }
    const savedOrigins = this.disorderedPieceOriginPool.map((o) => ({ ...o, used: false }));

    // Quietly clear any active resign decomposition or prior anti-entropy state without firing stale callbacks
    this.resignOnComplete = null;
    if (this.resignDecompositionActive) {
      this.resetResignDecomposition();
    }
    this.antiEntropyOnComplete = null;
    if (this.antiEntropyActive) {
      this.resetAntiEntropyReassembly();
    }
    if (this.boardEntranceActive) {
      this.boardEntranceActive = false;
    }
    this.setBoardAssemblyOffsetY(0);

    if (this.dragOriginSquare) {
      this.cancelActiveDrag(true);
    }
    this.stopCalculationPreview(false);
    this.stopSearchTreeThinLines();
    if (this.wildDogPhase !== 'idle') {
      this.stopWildDogRun(true);
    }
    if (this.hamsterActive) {
      this.stopHamsterChase();
    }
    this.stopOpeningFlowchart();
    this.stopCalcPureTree();

    for (const anim of this.animations) {
      anim.obj.position.copy(anim.endPos);
      anim.obj.quaternion.copy(anim.origQuat);
    }
    this.animations = [];
    this.finalizeCaptureSweeps();

    // Synchronously populate all 32 starting pieces for targetFen so frame 0 has every figure ready
    const targetFen =
      options?.targetFen ||
      this.latestSyncedState?.fen ||
      'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    this.lastPiecesBoardKey = '';
    this.syncPieces(targetFen, null);

    if (this.powerSaveMode) {
      this.disorderedPieceOriginPool = [];
      if (this.latestSyncedState) {
        this.applyVisualState({ ...this.latestSyncedState, fen: targetFen }, null);
      } else {
        this.requestRender();
      }
      options?.onComplete?.();
      return;
    }

    this.antiEntropyOnComplete = options?.onComplete ?? null;

    // Hide flat 2D rings, plates, legal markers, speech halos, arrows, and under-board table/recess during void reassembly
    this.hoverRing.visible = false;
    this.selectedRing.visible = false;
    this.checkRing.visible = false;
    this.lastFromPlate.visible = false;
    this.lastToPlate.visible = false;
    while (this.legalMarkerGroup.children.length > 0) {
      this.legalMarkerGroup.remove(this.legalMarkerGroup.children[0]);
    }
    this.syncSpeechHighlights([]);
    this.syncArrows([]);

    if (this.recessBedMesh) this.recessBedMesh.visible = false;
    if (this.contactPlaneMesh) this.contactPlaneMesh.visible = false;
    if (this.tableMesh) this.tableMesh.visible = false;

    // Keep omnidirectional spawn points clear of the active camera lens so incoming objects never clip the near plane
    const camPos = this.camera.position;
    const ensureCameraClearance = (pos: THREE.Vector3, minClearance = 3.4): void => {
      const dx = pos.x - camPos.x;
      const dy = pos.y - camPos.y;
      const dz = pos.z - camPos.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < minClearance) {
        const inv = dist > 0.001 ? minClearance / dist : 1;
        pos.set(
          camPos.x + (dist > 0.001 ? dx * inv : minClearance),
          camPos.y + (dist > 0.001 ? dy * inv : -1.2),
          camPos.z + (dist > 0.001 ? dz * inv : 0),
        );
      }
    };

    // 1. Disordered Walnut Frame initial 3D off-axis state (sweeps in sideways & upward FIRST: 0.00s -> 1.48s)
    const frameSpawnAngle =
      ((Math.round(Math.abs(camPos.x * 13 + camPos.z * 7)) % 8) / 8) * Math.PI * 2 + 0.58;
    this.antiEntropyFrameStartPos.set(
      Math.cos(frameSpawnAngle) * 9.8,
      -5.6,
      Math.sin(frameSpawnAngle) * 9.4,
    );
    ensureCameraClearance(this.antiEntropyFrameStartPos, 4.5);
    this.antiEntropyFrameCtrlPos.set(
      Math.cos(frameSpawnAngle) * 1.15,
      BOARD_TOP_Y + 0.62,
      Math.sin(frameSpawnAngle) * 1.15,
    );
    _resignEuler.set(-1.12, 0.78, 0.88);
    this.antiEntropyFrameStartQuat.setFromEuler(_resignEuler);
    if (this.mainSlabMesh) {
      this.mainSlabMesh.visible = true;
    }
    if (this.frameRimMesh) {
      this.frameRimMesh.visible = true;
    }

    // 2. Disordered 32 Volumetric 3D Coordinates streaming in from ALL 360° sideways, lower, and upper directions
    //    (backwards radial order: outer corners A,H,1,8 first -> center D,E,4,5 last)
    this.antiEntropyCoords = [];
    const wantCoordsVisible = this.latestSyncedState?.showCoordinates ?? true;
    if (wantCoordsVisible && this.coordGroup.children.length > 0) {
      this.coordGroup.visible = true;
      for (const mat of this.coordMaterials) {
        mat.depthWrite = true;
        mat.alphaTest = 0.13;
      }
      const minCoordR = Math.hypot(0.5, 4.22);
      const maxCoordR = Math.hypot(3.5, 4.22);
      let cIdx = 0;
      for (const child of this.coordGroup.children) {
        const mesh = child as THREE.Mesh;
        mesh.visible = true;
        mesh.geometry.setDrawRange(0, 36);
        const restPos = mesh.position.clone();
        const restQuat = mesh.quaternion.clone();
        const radialDist = Math.hypot(restPos.x, restPos.z);
        const radialNorm = THREE.MathUtils.clamp(
          (radialDist - minCoordR) / Math.max(0.01, maxCoordR - minCoordR),
          0,
          1,
        );
        const angle = Math.atan2(restPos.z, restPos.x);
        const seedA = ((cIdx * 47 + 13) % 97) / 97;
        const seedB = ((cIdx * 71 + 29) % 89) / 89;
        const seedC = ((cIdx * 83 + 41) % 101) / 101;
        // Full 360° omnidirectional azimuth + full 3D elevation (below, sideways/level, and above)
        const incomingAzimuth = angle + (seedB - 0.5) * 1.95;
        const horizScatter = 7.4 + seedA * 7.6;
        // Vertical bands spanning gravity depths (-9.2) through level sideways flanks (0..+2.5) up to elevated sky (+6.8)
        const startY = -9.2 + seedC * 16.0;
        const startPos = new THREE.Vector3(
          restPos.x + Math.cos(incomingAzimuth) * horizScatter,
          startY,
          restPos.z + Math.sin(incomingAzimuth) * horizScatter,
        );
        ensureCameraClearance(startPos, 3.5);
        const ctrlPos = new THREE.Vector3(
          THREE.MathUtils.lerp(startPos.x, restPos.x, 0.78),
          BOARD_TOP_Y + 0.65 + seedB * 0.48 + Math.max(0, startY) * 0.14,
          THREE.MathUtils.lerp(startPos.z, restPos.z, 0.78),
        );
        const signX = cIdx % 2 === 0 ? 1 : -1;
        const signZ = cIdx % 3 === 0 ? -1 : 1;
        _resignEuler.set(
          signX * (2.6 + seedA * 2.4),
          (seedB - 0.5) * 4.4,
          signZ * (2.3 + seedB * 2.5),
        );
        const startQuat = new THREE.Quaternion().setFromEuler(_resignEuler).multiply(restQuat);

        // Outer corners (radialNorm = 1) start at ~0.18s & lock onto rim at ~1.44s;
        // Center coords (radialNorm = 0) start at ~0.82s & lock onto rim at ~2.08s
        const invRadial = 1 - radialNorm;
        const startDelay = 0.18 + invRadial * 0.62 + seedA * 0.06;
        const duration = 1.24 + seedB * 0.08;

        mesh.position.copy(startPos);
        mesh.quaternion.copy(startQuat);

        this.antiEntropyCoords.push({
          mesh,
          restPos,
          restQuat,
          startPos,
          ctrlPos,
          startQuat,
          startDelay,
          duration,
          locked: false,
        });
        cIdx++;
      }
    } else {
      this.coordGroup.visible = false;
    }

    // 3. Disordered 64 Thick Marquetry Squares converging from ALL 360° sideways & 3D vertical directions
    //    (backwards centripetal order: outer corners a1/h1/a8/h8 -> center d4/e4/d5/e5)
    this.antiEntropyTiles = [];
    const tileArriveBySquare = new Map<string, number>();
    for (let i = 0; i < this.boardSquareTiles.length; i++) {
      const tile = this.boardSquareTiles[i];
      tile.mesh.visible = true;
      const seedA = ((i * 53 + 17) % 101) / 101;
      const seedB = ((i * 79 + 31) % 97) / 97;
      const seedC = ((i * 61 + 43) % 103) / 103;
      const invRadial = 1 - tile.radialNorm;
      // Golden-angle-enriched 360° distribution blended with tile's outward direction so every side of the screen streams inward
      const incomingAzimuth =
        tile.angle + (seedB - 0.5) * 1.85 + (i % 4 === 0 ? 0.45 : i % 4 === 2 ? -0.45 : 0);
      const horizScatter = 7.6 + seedA * 8.4 + tile.radialNorm * 1.4;
      // Full 3D elevation distribution: gravity-pulled below (-9.8..-2.5), sideways level (-2.5..+2.8), and upper sky (+2.8..+7.2)
      const startY = -9.8 + seedC * 17.0;
      const startPos = new THREE.Vector3(
        tile.restPos.x + Math.cos(incomingAzimuth) * horizScatter,
        startY,
        tile.restPos.z + Math.sin(incomingAzimuth) * horizScatter,
      );
      ensureCameraClearance(startPos, 3.6);
      // Curve smoothly inward and arch slightly above the marquetry frame bed on final approach so sideways tiles seat cleanly
      const ctrlPos = new THREE.Vector3(
        THREE.MathUtils.lerp(startPos.x, tile.restPos.x, 0.78),
        tile.restPos.y + 0.56 + invRadial * 0.24 + Math.max(0, startY) * 0.14,
        THREE.MathUtils.lerp(startPos.z, tile.restPos.z, 0.78),
      );
      _resignEuler.set(
        tile.tumbleVelX * (2.6 + seedA * 1.8),
        tile.tumbleVelY * (3.1 + seedB * 2.0),
        tile.tumbleVelZ * (2.6 + seedB * 1.8),
      );
      const startQuat = new THREE.Quaternion().setFromEuler(_resignEuler).multiply(tile.restQuat);

      // Outer corners arrive at ~1.66s (right after frame stabilizes at 1.48s);
      // Center 4 squares (d4, e4, d5, e5) arrive last at ~2.92s!
      const startDelay = 0.34 + invRadial * 1.18 + seedA * 0.07;
      const duration = 1.3 + seedB * 0.06;
      const arriveTime = startDelay + duration;
      tileArriveBySquare.set(tile.square, arriveTime);

      tile.mesh.position.copy(startPos);
      tile.mesh.quaternion.copy(startQuat);

      this.antiEntropyTiles.push({
        tile,
        startPos,
        ctrlPos,
        startQuat,
        startDelay,
        duration,
        arriveTime,
      });
    }

    // 4. All 32 Play-Ready Pieces converging from ALL 360° sideways, lower, and elevated 3D directions
    //    into their exact home starting squares!
    this.antiEntropyFigures = [];
    const findContactShadow = (grp: THREE.Group): THREE.Object3D | null => {
      for (const child of grp.children) {
        const mesh = child as THREE.Mesh;
        if (mesh.isMesh && mesh.material === this.pieceContactShadowMat) {
          return mesh;
        }
      }
      return null;
    };

    // Match displaced/lost pieces first so every piece that moved or was captured visibly returns from its scattered sector!
    const takeMatchingOrigin = (
      color: PieceColor,
      type: PieceType,
      homeX: number,
      homeZ: number,
    ): DisorderedPieceOrigin | null => {
      let bestIdx = -1;
      let bestScore = -Infinity;
      for (let i = 0; i < savedOrigins.length; i++) {
        const cand = savedOrigins[i];
        if (cand.used || cand.color !== color || cand.type !== type) continue;
        const disp = Math.hypot(cand.x - homeX, cand.z - homeZ);
        // Prefer pieces that were captured or genuinely displaced away from this home square
        const score = (cand.wasCaptured ? 20 : 0) + disp;
        if (score > bestScore) {
          bestScore = score;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        savedOrigins[bestIdx].used = true;
        return savedOrigins[bestIdx];
      }
      return null;
    };

    let fIdx = 0;
    for (const [sq, entry] of this.pieceMap.entries()) {
      const grp = entry.group;
      grp.visible = true;
      grp.scale.setScalar(1);
      grp.quaternion.identity();
      const restPos = squareToWorld(sq).clone();
      const restQuat = grp.quaternion.clone();
      const contactShadow = findContactShadow(grp);
      if (contactShadow) {
        contactShadow.visible = false;
      }

      const origin = takeMatchingOrigin(entry.color, entry.type, restPos.x, restPos.z);
      const seedA = ((sq.charCodeAt(0) * 37 + sq.charCodeAt(1) * 23 + fIdx * 19) % 103) / 103;
      const seedB = ((sq.charCodeAt(0) * 59 + sq.charCodeAt(1) * 41 + fIdx * 29) % 97) / 97;
      const seedC = ((sq.charCodeAt(0) * 73 + sq.charCodeAt(1) * 31 + fIdx * 43) % 107) / 107;

      const baseOriginX = origin ? origin.x : restPos.x;
      const baseOriginZ = origin ? origin.z : restPos.z;
      // Golden-angle 360° fan blended with each piece's disordered/home sector so pieces stream in from every direction
      const baseAzimuth = Math.atan2(baseOriginZ, baseOriginX);
      const incomingAzimuth =
        origin
          ? baseAzimuth + (seedB - 0.5) * 1.65
          : (fIdx * 2.39996323 + seedB * 0.65) % (Math.PI * 2);
      const horizScatter = (origin?.wasCaptured ? 7.8 : 8.4) + seedA * 8.6;
      const startY = -9.4 + seedC * 17.2;

      const startPos = new THREE.Vector3(
        baseOriginX + Math.cos(incomingAzimuth) * horizScatter,
        startY,
        baseOriginZ + Math.sin(incomingAzimuth) * horizScatter,
      );
      ensureCameraClearance(startPos, 3.6);
      // High sweeping Bezier apex above the home square so pieces streaming in from all sideways/low/high directions
      // descend upright onto their starting squares without clipping adjacent pieces
      const ctrlPos = new THREE.Vector3(
        THREE.MathUtils.lerp(startPos.x, restPos.x, 0.76),
        BOARD_TOP_Y + (origin?.wasCaptured ? 1.55 : 1.18) + seedB * 0.48 + Math.max(0, startY) * 0.16,
        THREE.MathUtils.lerp(startPos.z, restPos.z, 0.76),
      );

      const signX = fIdx % 2 === 0 ? 1 : -1;
      const signZ = (fIdx + 1) % 3 === 0 ? -1 : 1;
      _resignEuler.set(
        signX * (2.35 + seedA * 2.1),
        (seedB - 0.5) * 3.8,
        signZ * (2.25 + seedB * 2.1),
      );
      const startQuat = new THREE.Quaternion().setFromEuler(_resignEuler).multiply(restQuat);
      const startScale = origin?.wasCaptured ? 0.68 : 1.0;

      const homeTileArrive = tileArriveBySquare.get(sq) ?? 2.35;
      const isBackRank = sq[1] === '1' || sq[1] === '8';
      const pieceOrderBonus = isBackRank ? 0.0 : 0.24;
      const capturedBonus = origin?.wasCaptured ? 0.16 : 0;
      const desiredArrive =
        homeTileArrive + 0.52 + pieceOrderBonus + capturedBonus + seedA * 0.14;
      const duration = 1.42 + (origin?.wasCaptured ? 0.16 : 0) + seedB * 0.1;
      const startDelay = Math.max(0.46, desiredArrive - duration);

      grp.position.copy(startPos);
      grp.quaternion.copy(startQuat);
      grp.scale.setScalar(startScale);

      this.antiEntropyFigures.push({
        group: grp,
        contactShadow,
        restPos,
        restQuat,
        startPos,
        ctrlPos,
        startQuat,
        startScale,
        startDelay,
        duration,
        peakArcLift: origin?.wasCaptured ? 0.62 : 0.42,
      });
      fIdx++;
    }

    // Consume snapshot pool once bound to this re-assembly
    this.disorderedPieceOriginPool = [];

    this.antiEntropyActive = true;
    this.antiEntropyElapsed = 0;
    // Apply t = 0 initial transforms immediately so frame 0 starts completely in disorder
    this.updateNewMatchAntiEntropy(0);
    this.requestRender();
  }

  public resetAntiEntropyReassembly(): void {
    const wasActive =
      this.antiEntropyActive ||
      this.antiEntropyTiles.length > 0 ||
      this.antiEntropyCoords.length > 0 ||
      this.antiEntropyFigures.length > 0;
    this.antiEntropyActive = false;
    this.antiEntropyElapsed = 0;
    this.antiEntropyOnComplete = null;
    if (!wasActive || this.webglUnavailable) return;

    for (const tile of this.boardSquareTiles) {
      tile.mesh.visible = true;
      tile.mesh.position.copy(tile.restPos);
      tile.mesh.quaternion.copy(tile.restQuat);
    }
    this.antiEntropyTiles = [];

    if (this.tableMesh) {
      this.tableMesh.visible = true;
      this.tableMesh.position.y = TABLE_MESH_CENTER_Y;
    }
    if (this.contactPlaneMesh) {
      this.contactPlaneMesh.visible = true;
      this.contactPlaneMesh.position.y = TABLE_SURFACE_Y;
    }
    if (this.recessBedMesh) {
      this.recessBedMesh.visible = true;
      this.recessBedMesh.position.y = 0.0475;
    }
    if (this.mainSlabMesh) {
      this.mainSlabMesh.visible = true;
      this.mainSlabMesh.position.set(0, this.mainSlabRestY, 0);
      this.mainSlabMesh.quaternion.identity();
    }
    if (this.frameRimMesh) {
      this.frameRimMesh.visible = true;
      this.frameRimMesh.position.set(0, this.frameRimRestY, 0);
      this.frameRimMesh.quaternion.identity();
    }

    for (const c of this.antiEntropyCoords) {
      c.mesh.visible = true;
      c.mesh.position.copy(c.restPos);
      c.mesh.quaternion.copy(c.restQuat);
      c.mesh.geometry.setDrawRange(0, 6);
    }
    this.antiEntropyCoords = [];
    for (const mat of this.coordMaterials) {
      mat.depthWrite = false;
      mat.alphaTest = 0.004;
    }
    this.coordGroup.position.set(0, 0, 0);
    this.coordGroup.quaternion.identity();
    this.coordGroup.visible = this.latestSyncedState?.showCoordinates ?? true;

    for (const fig of this.antiEntropyFigures) {
      fig.group.visible = true;
      fig.group.position.copy(fig.restPos);
      fig.group.quaternion.copy(fig.restQuat);
      fig.group.scale.setScalar(1);
      if (fig.contactShadow) {
        fig.contactShadow.visible = true;
      }
    }
    this.antiEntropyFigures = [];

    this.lastPiecesBoardKey = '';
    if (this.latestSyncedState) {
      this.applyVisualState(this.latestSyncedState, null);
    } else {
      this.requestRender();
    }
  }

  private updateNewMatchAntiEntropy(dt: number): boolean {
    if (!this.antiEntropyActive) return false;

    this.antiEntropyElapsed += dt;
    const t = this.antiEntropyElapsed;
    let allSettled = true;

    // 1. Stage 1 (0.00s -> 1.48s): Heavy Walnut Frame rises & untumbles first onto (0, BOARD_TOP_Y, 0)
    const frameDur = 1.48;
    const rawFrameU = THREE.MathUtils.clamp(t / frameDur, 0, 1);
    if (rawFrameU < 1) {
      allSettled = false;
      const u = 1 - Math.pow(1 - rawFrameU, 3.1);
      const invU = 1 - u;
      const fx =
        invU * invU * this.antiEntropyFrameStartPos.x +
        2 * invU * u * this.antiEntropyFrameCtrlPos.x;
      const fy =
        invU * invU * this.antiEntropyFrameStartPos.y +
        2 * invU * u * this.antiEntropyFrameCtrlPos.y +
        u * u * BOARD_TOP_Y;
      const fz =
        invU * invU * this.antiEntropyFrameStartPos.z +
        2 * invU * u * this.antiEntropyFrameCtrlPos.z;
      const rotU = 1 - Math.pow(1 - rawFrameU, 2.75);
      _antiQuatB.identity();
      _antiQuatA.slerpQuaternions(this.antiEntropyFrameStartQuat, _antiQuatB, rotU);

      if (this.mainSlabMesh) {
        _resignPivotOffset
          .set(0, this.mainSlabRestY - BOARD_TOP_Y, 0)
          .applyQuaternion(_antiQuatA);
        this.mainSlabMesh.position.set(
          fx + _resignPivotOffset.x,
          fy + _resignPivotOffset.y,
          fz + _resignPivotOffset.z,
        );
        this.mainSlabMesh.quaternion.copy(_antiQuatA);
      }
      if (this.frameRimMesh) {
        _resignPivotOffset
          .set(0, this.frameRimRestY - BOARD_TOP_Y, 0)
          .applyQuaternion(_antiQuatA);
        this.frameRimMesh.position.set(
          fx + _resignPivotOffset.x,
          fy + _resignPivotOffset.y,
          fz + _resignPivotOffset.z,
        );
        this.frameRimMesh.quaternion.copy(_antiQuatA);
      }
    } else {
      if (this.mainSlabMesh) {
        this.mainSlabMesh.position.set(0, this.mainSlabRestY, 0);
        this.mainSlabMesh.quaternion.identity();
      }
      if (this.frameRimMesh) {
        this.frameRimMesh.position.set(0, this.frameRimRestY, 0);
        this.frameRimMesh.quaternion.identity();
      }
    }

    // 2. Stage 2 (0.18s -> 2.15s): 32 Volumetric 3D Coordinates swirl up into their carved walnut rim grooves
    //    in backwards radial order (outer corners A,H,1,8 first -> center D,E,4,5 last)
    let allCoordsLocked = true;
    for (let i = 0; i < this.antiEntropyCoords.length; i++) {
      const c = this.antiEntropyCoords[i];
      const rawU = THREE.MathUtils.clamp((t - c.startDelay) / c.duration, 0, 1);
      if (rawU <= 0) {
        allSettled = false;
        allCoordsLocked = false;
        c.mesh.position.copy(c.startPos);
        c.mesh.quaternion.copy(c.startQuat);
      } else if (rawU < 1) {
        allSettled = false;
        allCoordsLocked = false;
        const u = 1 - Math.pow(1 - rawU, 3.0);
        const invU = 1 - u;
        const x =
          invU * invU * c.startPos.x +
          2 * invU * u * c.ctrlPos.x +
          u * u * c.restPos.x;
        const y =
          invU * invU * c.startPos.y +
          2 * invU * u * c.ctrlPos.y +
          u * u * c.restPos.y;
        const z =
          invU * invU * c.startPos.z +
          2 * invU * u * c.ctrlPos.z +
          u * u * c.restPos.z;
        c.mesh.position.set(x, y, z);

        const rotU = 1 - Math.pow(1 - rawU, 2.7);
        c.mesh.quaternion.slerpQuaternions(c.startQuat, c.restQuat, rotU);
      } else if (!c.locked) {
        c.locked = true;
        c.mesh.position.copy(c.restPos);
        c.mesh.quaternion.copy(c.restQuat);
        c.mesh.geometry.setDrawRange(0, 6);
      }
    }
    if (allCoordsLocked && this.antiEntropyCoords.length > 0) {
      for (const mat of this.coordMaterials) {
        if (mat.depthWrite) {
          mat.depthWrite = false;
          mat.alphaTest = 0.004;
        }
      }
    }

    // 3. Stage 3 (0.34s -> 2.98s): 64 Thick Marquetry Squares assemble inward in a reverse centripetal wave
    //    (outer corners a1/h1/a8/h8 lock in first -> center 4 squares d4/e4/d5/e5 seal the board last)
    let allTilesLocked = true;
    for (let i = 0; i < this.antiEntropyTiles.length; i++) {
      const rec = this.antiEntropyTiles[i];
      const tile = rec.tile;
      const rawU = THREE.MathUtils.clamp((t - rec.startDelay) / rec.duration, 0, 1);
      if (rawU <= 0) {
        allSettled = false;
        allTilesLocked = false;
        tile.mesh.position.copy(rec.startPos);
        tile.mesh.quaternion.copy(rec.startQuat);
      } else if (rawU < 1) {
        allSettled = false;
        allTilesLocked = false;
        const u = 1 - Math.pow(1 - rawU, 3.15);
        const invU = 1 - u;
        const bx =
          invU * invU * rec.startPos.x +
          2 * invU * u * rec.ctrlPos.x +
          u * u * tile.restPos.x;
        const by =
          invU * invU * rec.startPos.y +
          2 * invU * u * rec.ctrlPos.y +
          u * u * tile.restPos.y;
        const bz =
          invU * invU * rec.startPos.z +
          2 * invU * u * rec.ctrlPos.z +
          u * u * tile.restPos.z;

        // Subtle reverse centripetal wave crest as each square approaches the marquetry bed
        const crestEnv = Math.sin(rawU * Math.PI) * THREE.MathUtils.smoothstep(rawU, 0.35, 0.88);
        const waveCrestY = 0.11 * crestEnv;
        const wavePitch = 0.085 * crestEnv * (1 - rawU);

        tile.mesh.position.set(bx, by + waveCrestY, bz);

        const rotU = 1 - Math.pow(1 - rawU, 2.85);
        _antiQuatA.slerpQuaternions(rec.startQuat, tile.restQuat, rotU);
        _resignWaveAxis.set(tile.waveAxisX, 0, tile.waveAxisZ);
        _antiQuatB.setFromAxisAngle(_resignWaveAxis, wavePitch);
        tile.mesh.quaternion.copy(_antiQuatB).multiply(_antiQuatA);
      } else {
        tile.mesh.position.copy(tile.restPos);
        tile.mesh.quaternion.copy(tile.restQuat);
      }
    }

    if (allTilesLocked) {
      if (this.recessBedMesh && !this.recessBedMesh.visible) {
        this.recessBedMesh.visible = true;
        this.recessBedMesh.position.y = 0.0475;
      }
      if (this.contactPlaneMesh && !this.contactPlaneMesh.visible) {
        this.contactPlaneMesh.visible = true;
        this.contactPlaneMesh.position.y = TABLE_SURFACE_Y;
      }
      if (this.tableMesh && !this.tableMesh.visible) {
        this.tableMesh.visible = true;
        this.tableMesh.position.y = TABLE_MESH_CENTER_Y;
      }
    }

    // 4. Stage 4 (0.46s -> 3.98s): All 32 Play-Ready Pieces soar up from their lost/disordered positions,
    //    untumble upright in mid-air, and touch down cleanly onto their starting squares
    for (let i = 0; i < this.antiEntropyFigures.length; i++) {
      const fig = this.antiEntropyFigures[i];
      const rawU = THREE.MathUtils.clamp((t - fig.startDelay) / fig.duration, 0, 1);
      if (rawU <= 0) {
        allSettled = false;
        fig.group.position.copy(fig.startPos);
        fig.group.quaternion.copy(fig.startQuat);
        fig.group.scale.setScalar(fig.startScale);
        if (fig.contactShadow) fig.contactShadow.visible = false;
      } else if (rawU < 1) {
        allSettled = false;
        const u = 1 - Math.pow(1 - rawU, 2.95);
        const invU = 1 - u;
        const x =
          invU * invU * fig.startPos.x +
          2 * invU * u * fig.ctrlPos.x +
          u * u * fig.restPos.x;
        const baseY =
          invU * invU * fig.startPos.y +
          2 * invU * u * fig.ctrlPos.y +
          u * u * fig.restPos.y;
        const z =
          invU * invU * fig.startPos.z +
          2 * invU * u * fig.ctrlPos.z +
          u * u * fig.restPos.z;
        const arcLift = Math.sin(Math.pow(rawU, 0.82) * Math.PI) * fig.peakArcLift;
        fig.group.position.set(x, baseY + arcLift, z);

        // Untumble slightly ahead of touchdown so the base descends upright onto the square
        const rotU = 1 - Math.pow(1 - Math.min(1, rawU * 1.12), 2.7);
        fig.group.quaternion.slerpQuaternions(fig.startQuat, fig.restQuat, rotU);

        if (fig.startScale !== 1) {
          const sU = THREE.MathUtils.smoothstep(rawU, 0.08, 0.82);
          fig.group.scale.setScalar(THREE.MathUtils.lerp(fig.startScale, 1, sU));
        }
        if (fig.contactShadow) {
          fig.contactShadow.visible = rawU >= 0.94;
        }
      } else {
        fig.group.position.copy(fig.restPos);
        fig.group.quaternion.copy(fig.restQuat);
        fig.group.scale.setScalar(1);
        if (fig.contactShadow) {
          fig.contactShadow.visible = true;
        }
      }
    }

    if (allSettled) {
      this.antiEntropyActive = false;
      this.antiEntropyTiles = [];
      this.antiEntropyCoords = [];
      this.antiEntropyFigures = [];
      if (this.recessBedMesh) this.recessBedMesh.visible = true;
      if (this.contactPlaneMesh) this.contactPlaneMesh.visible = true;
      if (this.tableMesh) this.tableMesh.visible = true;
      this.coordGroup.visible = this.latestSyncedState?.showCoordinates ?? true;

      const doneCb = this.antiEntropyOnComplete;
      this.antiEntropyOnComplete = null;

      this.lastPiecesBoardKey = '';
      if (this.latestSyncedState) {
        this.applyVisualState(this.latestSyncedState, null);
      }
      doneCb?.();
      return false;
    }

    return true;
  }

  public dispose(): void {
    this.disposed = true;
    this.stopCalculationPreview(false);
    this.stopSearchTreeThinLines();
    this.stopWildDogRun(false);
    this.stopHamsterChase();
    this.stopOpeningFlowchart();
    this.stopCalcPureTree();
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.clearTimeout(this.powerSaveTimerId);
    this.powerSaveTimerId = 0;
    this.resizeObserver?.disconnect();

    if (this.webglUnavailable || !this.renderer) return;

    this.finalizeCaptureSweeps();
    this.wildDog?.dispose();
    this.wildDog = null;
    this.hamsterGrey?.dispose();
    this.hamsterGrey = null;
    this.hamsterWhite?.dispose();
    this.hamsterWhite = null;
    this.hamsterBrown?.dispose();
    this.hamsterBrown = null;
    this.openingFlowchart?.dispose();
    this.openingFlowchart = null;
    this.calcPureTree?.dispose();
    this.calcPureTree = null;

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.boundPointerDown, { capture: true });
    dom.removeEventListener('pointerup', this.boundPointerUp, { capture: true });
    dom.removeEventListener('pointermove', this.boundPointerMove, { capture: true });
    dom.removeEventListener('pointercancel', this.boundPointerCancel, { capture: true });
    dom.removeEventListener('pointerleave', this.boundPointerLeave);
    dom.removeEventListener('dblclick', this.boundDblClick);
    dom.removeEventListener('webglcontextlost', this.boundContextLost);
    dom.removeEventListener('webglcontextrestored', this.boundContextRestored);
    if (this.boundWindowPointerUp) {
      window.removeEventListener('pointerup', this.boundWindowPointerUp);
      window.removeEventListener('pointercancel', this.boundWindowPointerUp);
    }
    if (this.boundSystemWake) {
      window.removeEventListener('focus', this.boundSystemWake);
      window.removeEventListener('pageshow', this.boundSystemWake);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.boundSystemWake);
      }
    }

    this.controls.dispose();
    disposePieceGeometryCache(this.pieceGeoCache);
    this.legalQuietGeo.dispose();
    this.legalCaptureGeo.dispose();
    this.legalQuietMat.dispose();
    this.legalCaptureMat.dispose();
    this.speechHaloRingGeo.dispose();
    this.speechHaloDiscGeo.dispose();
    this.speechDangerRingMat.dispose();
    this.speechDangerDiscMat.dispose();
    this.speechAttackerRingMat.dispose();
    this.speechAttackerDiscMat.dispose();

    this.tileGeometries.forEach((g) => g.dispose());
    this.tileGeometries = [];
    this.hitboxGeo?.dispose();
    this.hitboxMat?.dispose();
    this.lightSquareMats.forEach((m) => m.dispose());
    this.darkSquareMats.forEach((m) => m.dispose());
    this.frameMat.dispose();
    this.recessBedMat.dispose();
    this.tableMat.dispose();
    this.whitePieceMats.body.dispose();
    this.whitePieceMats.collar.dispose();
    this.whitePieceMats.groove.dispose();
    this.blackPieceMats.body.dispose();
    this.blackPieceMats.collar.dispose();
    this.blackPieceMats.groove.dispose();
    for (const clonedSet of [
      this.whiteDangerMats,
      this.whiteAttackerMats,
      this.blackDangerMats,
      this.blackAttackerMats,
    ]) {
      clonedSet.body.dispose();
      clonedSet.collar.dispose();
      clonedSet.groove.dispose();
    }
    this.pieceContactShadowMat.dispose();

    this.envTexture?.dispose();

    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
