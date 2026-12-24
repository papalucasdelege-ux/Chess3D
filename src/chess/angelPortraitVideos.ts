import {
  CLIP_TEXT,
  DEFAULT_MUSIC_TRACKS,
  registerCaseMaxPlaysProvider,
  setMusicTracksOverride,
  setNextSeductionPlaybackAudio,
  setSeductionAudioUrlOverride,
  setThankJanAudioUrlOverride,
  type CommentaryCaseId,
  type MusicTrack,
  type SeductionTriggerMode,
  type VoiceClipId,
} from './opponentVoice';
import bundledAngelVideoMapJson from '../../public/assets/aistudio/angel_video_map.json';
import { stripAssetQuery, withAssetBuildVersion } from './assetVersion';
import { soundEngine } from '../three/sound';
import {
  STUDIO_AUDIO_COUNT,
  STUDIO_AUDIO_LIST,
  STUDIO_EXISTING_VIDEO_URLS,
  STUDIO_IMAGE_COUNT,
  STUDIO_IMAGE_LIST,
  STUDIO_MEDIA_LIST,
  STUDIO_MEDIA_TOTAL_BYTES,
  STUDIO_MEDIA_TOTAL_COUNT,
  STUDIO_MP3_COUNT,
  STUDIO_MP3_LIST,
  STUDIO_MP4_COUNT,
  STUDIO_MP4_LIST,
  STUDIO_OTHER_COUNT,
  STUDIO_OTHER_LIST,
  STUDIO_VIDEO_COUNT,
  STUDIO_VIDEO_LIST,
  resolveCompleteStudioMediaList,
  type StudioMediaEntry,
} from './studioMediaManifest';
import {
  getOrCreateStudioDeviceBlobUrl,
  startStudioMediaDevicePreloader,
  syncStudioRuntimeUrlsForPreload,
} from '../services/studioMediaPreloader';

export {
  STUDIO_MEDIA_LIST,
  STUDIO_VIDEO_LIST,
  STUDIO_AUDIO_LIST,
  STUDIO_IMAGE_LIST,
  STUDIO_OTHER_LIST,
  STUDIO_MP4_LIST,
  STUDIO_MP3_LIST,
  STUDIO_VIDEO_COUNT,
  STUDIO_AUDIO_COUNT,
  STUDIO_IMAGE_COUNT,
  STUDIO_OTHER_COUNT,
  STUDIO_MP4_COUNT,
  STUDIO_MP3_COUNT,
  STUDIO_MEDIA_TOTAL_COUNT,
  STUDIO_MEDIA_TOTAL_BYTES,
  resolveCompleteStudioMediaList,
  type StudioMediaEntry,
};

/**
 * True ONLY inside the AI Studio / local Vite development environment (`import.meta.env.DEV`)
 * and NOT on the shared preview (`ais-pre-*`) or deployed production build (`npm run build`).
 * Ensures the Chess Angel Video Studio UI is developer-only while all saved videos & rules
 * in `/public/assets/aistudio/angel_video_map.json` run automatically in the deployed app.
 */
export const IS_VIDEO_STUDIO_DEV_ENV =
  Boolean(import.meta.env.DEV) &&
  (typeof window === 'undefined' ||
    (!window.location.hostname.startsWith('ais-pre-') &&
      !window.matchMedia?.('(display-mode: standalone)').matches &&
      !(window.navigator as { standalone?: boolean }).standalone));

/**
 * Built-in frameless 3:4 portrait video played (silently, once, holding last frame)
 * whenever Chess Angel is idle / listening between spoken lines.
 */
export const ANGEL_IDLE_LISTENING_VIDEO_SRC =
  '/assets/aistudio/just_shaking_head_no_words_591ed115.mp4';

/**
 * Built-in default frameless 3:4 portrait speaking video (lip movements, silent video track).
 */
export const ANGEL_DEFAULT_SPEAKING_VIDEO_SRC =
  '/assets/aistudio/angel_default_speaking_default.mp4';

/**
 * Built-in locked Special Event video where Chess Angel lets the small white fluffy puppy
 * run underneath into her modal before it leaps out onto the 3D chessboard.
 */
export const ANGEL_DOG_RUN_VIDEO_SRC = '/assets/aistudio/builtin_dog_run.mp4';
export const ANGEL_VIDEO_NATIVE_W = 560;
export const ANGEL_VIDEO_NATIVE_H = 752;
export const DEFAULT_DOG_RUN_EXIT_Y_PX = 361; // 48% of 752px portrait height
export const DEFAULT_DOG_RUN_EXIT_X_PX = 123; // 22% of 560px portrait width
export const DEFAULT_OPENING_FLOWCHART_START_SEC = 4.65;
export const DEFAULT_OPENING_FLOWCHART_DENSITY = 1.0;
export const DEFAULT_CALC_PURE_TREE_OFFSET_X = 0;
export const DEFAULT_CALC_PURE_TREE_OFFSET_Y = 0;
export const DEFAULT_CALC_PURE_TREE_DENSITY = 1.0;
export const DEFAULT_ANGEL_BG_TRANSPARENCY = 0.3;

/**
 * Built-in locked Special Event video where Chess Angel dances amid sparkling golden star dust.
 */
export const ANGEL_DANCE_STARS_VIDEO_SRC = '/assets/aistudio/builtin_dance_stars.mp4';

/**
 * Built-in locked Mouse-Idle Sleep & Wake portrait videos.
 */
export const ANGEL_MOUSE_IDLE_SLEEP_VIDEO_SRC = '/assets/aistudio/builtin_mouse_idle_sleep.mp4';
export const ANGEL_MOUSE_IDLE_WAKE_VIDEO_SRC = '/assets/aistudio/builtin_mouse_wake_up.mp4';

export type AngelExpressionGroup =
  | 'welcome'
  | 'explaining'
  | 'distracted'
  | 'helpful'
  | 'warning'
  | 'attack'
  | 'impressed'
  | 'ending'
  | 'controls';

export type LipSyncRule = 'on' | 'off';

export type AngelEscapeCueKey = 'point_you' | 'point_me' | 'push_button';

export const ALL_ESCAPE_CUE_KEYS: readonly AngelEscapeCueKey[] = [
  'point_you',
  'point_me',
  'push_button',
] as const;

export type CaseEscapeCueRule = 'on' | 'off';

export type AngelEscapeSlotKey = AngelEscapeCueKey | `${AngelEscapeCueKey}_${number}`;

export const ESCAPE_CUE_SLOT_KEYS: Record<AngelEscapeCueKey, readonly AngelEscapeSlotKey[]> = {
  point_you: ['point_you', 'point_you_2', 'point_you_3', 'point_you_4', 'point_you_5', 'point_you_6'],
  point_me: ['point_me', 'point_me_2', 'point_me_3'],
  push_button: ['push_button', 'push_button_2', 'push_button_3', 'push_button_4'],
};

export function parseEscapeSlotNumber(cueKey: AngelEscapeCueKey, key: string): number {
  if (key === cueKey) return 1;
  const prefix = `${cueKey}_`;
  if (key.startsWith(prefix)) {
    const tail = key.slice(prefix.length);
    if (/^\d+$/.test(tail)) {
      const n = parseInt(tail, 10);
      if (Number.isFinite(n) && n >= 2) return n;
    }
  }
  return 0;
}

export function getEscapeSlotKey(cueKey: AngelEscapeCueKey, slotNum: number): AngelEscapeSlotKey {
  return slotNum <= 1 ? cueKey : (`${cueKey}_${slotNum}` as AngelEscapeSlotKey);
}

export interface DetectedTextEscapeCue {
  key: AngelEscapeCueKey;
  matchedPhrase: string;
  focalWord: string;
  charIndex: number;
  progressRatio: number;
  spokenWordSec: number;
  estimatedTriggerSec: number;
  forcedByOverride?: boolean;
}

export interface ResolvedActiveEscapeCue extends DetectedTextEscapeCue {
  videoUrl: string;
  videoApexSec: number;
  videoStartSeekSec: number;
}

export interface AngelLipSyncConfig {
  defaultEnabled: boolean;
  groups: Partial<Record<AngelExpressionGroup, LipSyncRule>>;
  cases: Partial<Record<CommentaryCaseId, LipSyncRule>>;
}

export type AngelCaseEscapeCuesMap = Partial<
  Record<CommentaryCaseId, Partial<Record<AngelEscapeCueKey, CaseEscapeCueRule>>>
>;

export type CaseAlternativeSlotKey = `${CommentaryCaseId}_${number}`;
export type AnyCaseSlotKey = CommentaryCaseId | CaseAlternativeSlotKey;

/**
 * Sayings that expose Primary (#1) + Alternative (#2..#N) .mp4 slots in Video Studio,
 * alternating automatically each time the saying triggers during gameplay.
 */
export const MULTI_SLOT_CASE_IDS: ReadonlySet<CommentaryCaseId> = new Set<CommentaryCaseId>([
  'intro',
  'hesitate_hint',
  'warn_fork_2step',
  'warn_double',
  'undo_done',
  'ask_promotion',
  'capture_minor',
  'checkmate_win',
  'checkmate_lose',
  'angel_muted',
]);

/**
 * Multi-slot sayings that support unlimited dynamically added options (`#1`, `#2`, `#3`, ... + Add Option)
 * in Video Studio.
 */
export const DYNAMIC_MULTI_SLOT_CASE_IDS: ReadonlySet<CommentaryCaseId> = new Set<CommentaryCaseId>([
  'seduction',
  'hesitate_hint',
  'undo_done',
  'ask_promotion',
  'angel_muted',
]);

export function isCaseDynamicMultiSlot(caseId: CommentaryCaseId): boolean {
  return DYNAMIC_MULTI_SLOT_CASE_IDS.has(caseId);
}

export function parseCaseSlotNumber(caseId: CommentaryCaseId, key: string): number {
  if (key === caseId) return 1;
  const prefix = `${caseId}_`;
  if (key.startsWith(prefix)) {
    const tail = key.slice(prefix.length);
    if (/^\d+$/.test(tail)) {
      const n = parseInt(tail, 10);
      if (Number.isFinite(n) && n >= 2) return n;
    }
  }
  return 0;
}

export function getCaseSlotKey(caseId: CommentaryCaseId, slotNum: number): AnyCaseSlotKey {
  return slotNum <= 1 ? caseId : (`${caseId}_${slotNum}` as AnyCaseSlotKey);
}

/**
 * Multi-slot sayings whose first trigger picks randomly among attached slots (#1 / #2 / #3...),
 * and whose subsequent triggers (including across matches) strictly alternate.
 */
const RANDOM_FIRST_THEN_ALTERNATE_CASE_IDS: ReadonlySet<CommentaryCaseId> =
  new Set<CommentaryCaseId>(['checkmate_win', 'checkmate_lose', 'undo_done']);

export const DEFAULT_VIDEO_MAX_PLAYS: Readonly<Record<string, number>> = {};

export const DEFAULT_VIDEO_PLAY_TO_END: Readonly<Record<string, boolean>> = {
  'case:seduction': true,
  'case:seduction_2': true,
  'case:seduction_3': true,
  'case:seduction_4': true,
  'case:seduction_5': true,
  'case:seduction_6': true,
  'case:intro': true,
  'case:intro_2': true,
  'case:checkmate_lose': true,
  'case:checkmate_lose_2': true,
  'case:checkmate_lose_constructed': true,
  'case:undo_done': true,
  'case:undo_done_2': true,
  'case:undo_done_3': true,
  'case:undo_done_4': true,
  'case:warn_fork_2step': true,
  'case:warn_fork_2step_2': true,
  'case:angel_modal_on': true,
  'case:angel_modal_off': true,
  'case:angel_muted': true,
  'case:thank_jan': true,
  'case:ask_promotion': true,
  'case:ask_promotion_2': true,
  'special:dog_run': true,
  'special:dance_stars': true,
  'case:tree_browse': false,
};

/**
 * Any custom or built-in portrait video longer than `LONG_VIDEO_AUTO_NO_CUT_MIN_SEC`
 * defaults to `No Cut - Play to End` (`true`) automatically and can NEVER be cut short
 * unless the developer explicitly unlocks it (`videoPlayToEnd[slotId] = false`) in Video Studio.
 */
export const LONG_VIDEO_AUTO_NO_CUT_MIN_SEC = 5.2;

export function parseSeductionSlotNumber(key: string): number {
  if (key === 'seduction') return 1;
  const m = /^seduction_(\d+)$/i.exec(key);
  if (m) {
    const n = parseInt(m[1], 10);
    if (Number.isFinite(n) && n >= 2) return n;
  }
  return 0;
}

export function getSeductionSlotKey(slotNum: number): AnyCaseSlotKey {
  return slotNum <= 1 ? 'seduction' : (`seduction_${slotNum}` as AnyCaseSlotKey);
}

export type AngelCompressionPreset =
  | 'lossless_21'
  | 'balanced_24'
  | 'mobile_27'
  | 'mute_only';

export interface AngelVideoOptimizedInfo {
  size: number;
  crf: number;
  width: number;
  height: number;
}

export interface AngelVideoMapPayload {
  idle?: string;
  idleVariants: Record<string, string>;
  defaultSpeaking?: string;
  mouseIdle?: string;
  mouseIdleWake?: string;
  groups: Partial<Record<AngelExpressionGroup, string>>;
  cases: Partial<Record<AnyCaseSlotKey, string>>;
  escapes: Partial<Record<AngelEscapeSlotKey, string>>;
  escapeEnabled?: Partial<Record<AngelEscapeCueKey, boolean>>;
  caseEscapeCues?: AngelCaseEscapeCuesMap;
  videoMaxPlays?: Record<string, number>;
  videoPlayToEnd?: Record<string, boolean>;
  lipSync?: AngelLipSyncConfig;
  videoDurations?: Record<string, number>;
  videoSizes?: Record<string, number>;
  videoOptimized?: Record<string, AngelVideoOptimizedInfo>;
  compressionPreset?: AngelCompressionPreset;
  escapeApexes?: Record<string, number>;
  seductionAudioUrl?: string;
  seductionAudioDuration?: number;
  seductionAudioVariants?: Record<string, string>;
  seductionAudioDurations?: Record<string, number>;
  seductionTriggerMode?: SeductionTriggerMode;
  thankJanAudioUrl?: string;
  thankJanAudioDuration?: number;
  udoBarkAudioUrl?: string;
  dogRunVideo?: string;
  dogRunJumpSec?: number;
  dogRunExitYPx?: number;
  dogRunExitXPx?: number;
  openingFlowchartStartSec?: number;
  openingFlowchartDensity?: number;
  calcPureTreeOffsetX?: number;
  calcPureTreeOffsetY?: number;
  calcPureTreeDensity?: number;
  angelBgTransparency?: number;
  danceStarsVideo?: string;
  musicTracks?: MusicTrack[];
}

/**
 * Exact measured duration in seconds (ffprobe) for every bundled Chess Angel MP3 voice clip (v1, v2, v3).
 */
export const VOICE_CLIP_DURATION_SEC: Record<VoiceClipId, number> = {
  alt_shown_v1: 6.0,
  alt_shown_v2: 4.4,
  alt_shown_v3: 4.2,
  calc_offer_v1: 8.7,
  calc_offer_v2: 6.5,
  calc_offer_v3: 4.8,
  calc_pure_v1: 5.9,
  calc_pure_v2: 5.3,
  calc_pure_v3: 4.4,
  calc_showing_v1: 5.5,
  calc_showing_v2: 5.5,
  calc_showing_v3: 5.3,
  calc_showing_v4: 5.4,
  calc_showing_v5: 6.0,
  calc_showing_v6: 5.1,
  calc_showing_v7: 5.4,
  calc_showing_v8: 4.7,
  capture_minor_v1: 3.0,
  capture_minor_v2: 3.9,
  capture_minor_v3: 1.9,
  capture_queen_v1: 4.3,
  capture_queen_v2: 3.7,
  capture_queen_v3: 3.9,
  capture_rook_v1: 5.0,
  capture_rook_v2: 4.1,
  capture_rook_v3: 3.2,
  castled_v1: 5.0,
  castled_v2: 2.7,
  castled_v3: 3.8,
  check_general_v1: 3.2,
  check_general_v2: 4.8,
  check_general_v3: 3.0,
  check_knight_v1: 4.4,
  check_knight_v2: 3.9,
  check_knight_v3: 3.8,
  check_queen_v1: 3.9,
  check_queen_v2: 4.6,
  check_queen_v3: 4.4,
  checkmate_lose_v1: 4.8,
  checkmate_lose_v2: 5.5,
  checkmate_lose_v3: 4.7,
  checkmate_lose_constructed_v1: 6.6,
  checkmate_lose_constructed_v2: 6.6,
  checkmate_lose_constructed_v3: 6.6,
  checkmate_undo_remind_v1: 4.7,
  checkmate_undo_remind_v2: 5.7,
  checkmate_undo_remind_v3: 5.7,
  checkmate_undo_remind_v4: 6.4,
  checkmate_undo_remind_v5: 5.8,
  checkmate_undo_remind_v6: 6.4,
  checkmate_undo_remind_v7: 5.7,
  checkmate_undo_remind_v8: 5.9,
  checkmate_undo_remind_v9: 5.5,
  checkmate_undo_remind_v10: 5.8,
  checkmate_undo_remind_v11: 6.3,
  checkmate_undo_remind_v12: 5.5,
  checkmate_undo_remind_v13: 6.7,
  checkmate_undo_remind_v14: 5.7,
  checkmate_undo_remind_v15: 6.3,
  checkmate_win_v1: 5.0,
  checkmate_win_v2: 4.5,
  checkmate_win_v3: 4.0,
  draw_v1: 4.7,
  draw_v2: 4.1,
  draw_v3: 3.9,
  hesitate_hint_v1: 8.1,
  hesitate_hint_v2: 5.8,
  hesitate_hint_v3: 5.4,
  hesitate_hint_v4: 3.1,
  hesitate_hint_v5: 2.1,
  hesitate_hint_v6: 1.6,
  hint_shown_v1: 4.9,
  hint_shown_v2: 4.5,
  hint_shown_v3: 4.4,
  intro_v1: 8.3,
  intro_v2: 5.7,
  intro_v3: 3.6,
  lost_queen_v1: 6.9,
  lost_queen_v2: 5.9,
  lost_queen_v3: 3.3,
  opening_v1: 8.4,
  opening_v2: 8.1,
  opening_v3: 8.3,
  player_check_v1: 3.9,
  player_check_v2: 3.9,
  player_check_v3: 4.8,
  promotion_v1: 5.4,
  promotion_v2: 3.3,
  promotion_v3: 3.9,
  seduction_v1: 217.6,
  seduction_v2: 217.6,
  seduction_v3: 217.6,
  stalemate_v1: 5.3,
  stalemate_v2: 4.9,
  stalemate_v3: 3.9,
  tree_browse_v1: 9.7,
  tree_browse_v2: 9.6,
  tree_browse_v3: 7.3,
  tree_browse_v4: 4.3,
  tree_browse_v5: 2.5,
  tree_browse_v6: 3.3,
  tree_browse_v7: 2.9,
  tree_browse_v8: 3.3,
  tree_browse_v9: 3.2,
  tree_browse_v10: 2.7,
  tree_browse_v11: 2.9,
  tree_browse_v12: 3.7,
  tree_browse_v13: 3.7,
  tree_browse_v14: 3.3,
  tree_browse_v15: 3.7,
  tree_browse_v16: 3.9,
  tree_browse_v17: 2.9,
  trial_confirm_1_v1: 7.2,
  trial_confirm_1_v2: 6.3,
  trial_confirm_1_v3: 4.6,
  trial_confirm_2_v1: 7.0,
  trial_confirm_2_v2: 5.8,
  trial_confirm_2_v3: 4.7,
  undo_done_v1: 7.7,
  undo_done_v2: 4.0,
  undo_done_v3: 3.7,
  warn_double_v1: 4.5,
  warn_double_v2: 4.2,
  warn_double_v3: 4.1,
  warn_fork_2step_v1: 5.5,
  warn_fork_2step_v2: 3.7,
  warn_fork_2step_v3: 2.9,
  warn_king_file_v1: 5.0,
  warn_king_file_v2: 3.5,
  warn_king_file_v3: 3.8,
  warn_mate_v1: 5.3,
  warn_mate_v2: 4.8,
  warn_mate_v3: 3.7,
  warn_pawn_promo_v1: 5.7,
  warn_pawn_promo_v2: 4.9,
  warn_pawn_promo_v3: 3.9,
  watch_bishop_v1: 3.9,
  watch_bishop_v2: 3.7,
  watch_bishop_v3: 3.5,
  watch_knight_v1: 3.9,
  watch_knight_v2: 4.2,
  watch_knight_v3: 3.3,
  watch_queen_v1: 4.1,
  watch_queen_v2: 4.0,
  watch_queen_v3: 3.9,
  watch_rook_v1: 4.1,
  watch_rook_v2: 3.7,
  watch_rook_v3: 3.2,
  wrong_better_alt_v1: 9.2,
  wrong_better_alt_v2: 6.5,
  wrong_better_alt_v3: 6.1,
  wrong_distracted_v1: 9.8,
  wrong_distracted_v2: 9.8,
  wrong_distracted_v3: 8.4,
  wrong_hang_minor_v1: 8.7,
  wrong_hang_minor_v2: 9.2,
  wrong_hang_minor_v3: 7.8,
  wrong_hang_queen_v1: 8.7,
  wrong_hang_queen_v2: 9.1,
  wrong_hang_queen_v3: 8.5,
  wrong_hang_rook_v1: 9.3,
  wrong_hang_rook_v2: 9.0,
  wrong_hang_rook_v3: 8.0,
  wrong_missed_tactic_v1: 9.9,
  wrong_missed_tactic_v2: 7.3,
  wrong_missed_tactic_v3: 6.8,
  wrong_positional_v1: 8.5,
  wrong_positional_v2: 7.8,
  wrong_positional_v3: 6.4,
  wrong_walk_mate_v1: 9.1,
  wrong_walk_mate_v2: 8.4,
  wrong_walk_mate_v3: 8.7,
  new_match_v1: 10.0,
  new_match_v2: 9.1,
  new_match_v3: 8.8,
  resign_v1: 7.2,
  resign_v2: 7.4,
  resign_v3: 7.7,
  save_game_v1: 9.0,
  save_game_v2: 6.1,
  save_game_v3: 4.7,
  load_game_v1: 7.0,
  load_game_v2: 5.3,
  load_game_v3: 5.1,
  level_beginner_v1: 7.5,
  level_beginner_v2: 6.3,
  level_beginner_v3: 3.7,
  level_intermediate_v1: 6.9,
  level_intermediate_v2: 5.2,
  level_intermediate_v3: 4.2,
  level_advanced_v1: 7.8,
  level_advanced_v2: 6.0,
  level_advanced_v3: 4.4,
  level_master_v1: 7.7,
  level_master_v2: 6.1,
  level_master_v3: 4.5,
  level_grandmaster_v1: 8.2,
  level_grandmaster_v2: 7.6,
  level_grandmaster_v3: 3.8,
  clock_timeout_v1: 8.5,
  clock_timeout_v2: 8.0,
  clock_timeout_v3: 6.1,
  clock_remind_v1: 7.4,
  clock_remind_v2: 7.6,
  clock_remind_v3: 6.8,
  angel_modal_on_v1: 5.0,
  angel_modal_on_v2: 5.0,
  angel_modal_on_v3: 3.7,
  angel_modal_off_v1: 6.7,
  angel_modal_off_v2: 6.4,
  angel_modal_off_v3: 4.8,
  angel_muted_v1: 7.1,
  angel_muted_v2: 7.1,
  angel_muted_v3: 7.1,
  thank_jan_v1: 8.9,
  thank_jan_v2: 8.5,
  thank_jan_v3: 9.9,
  ask_promotion_v1: 8.9,
  ask_promotion_v2: 8.0,
  ask_promotion_v3: 6.3,
  intro_sun_morning: 5.3,
  intro_sun_afternoon: 5.2,
  intro_sun_evening: 4.9,
  intro_mon_morning: 4.7,
  intro_mon_afternoon: 5.1,
  intro_mon_evening: 5.1,
  intro_tue_morning: 5.2,
  intro_tue_afternoon: 5.0,
  intro_tue_evening: 5.2,
  intro_wed_morning: 5.1,
  intro_wed_afternoon: 4.9,
  intro_wed_evening: 5.0,
  intro_thu_morning: 5.2,
  intro_thu_afternoon: 5.5,
  intro_thu_evening: 5.0,
  intro_fri_morning: 5.4,
  intro_fri_afternoon: 5.1,
  intro_fri_evening: 5.0,
  intro_sat_morning: 4.8,
  intro_sat_afternoon: 4.7,
  intro_sat_evening: 5.2,
  intro_v4: 4.7,
  intro_v5: 5.4,
  intro_v6: 4.9,
  intro_v7: 5.3,
  intro_v8: 4.6,
  opening_v4: 8.2,
  opening_v5: 8.4,
  opening_v6: 8.6,
  checkmate_win_v4: 7.0,
  checkmate_win_v5: 6.8,
  checkmate_lose_v4: 6.0,
  checkmate_lose_v5: 6.6,
  checkmate_lose_constructed_v4: 6.2,
  checkmate_lose_constructed_v5: 5.7,
  checkmate_undo_remind_v16: 5.5,
  checkmate_undo_remind_v17: 5.7,
  stalemate_v4: 5.8,
  stalemate_v5: 5.6,
  draw_v4: 6.3,
  draw_v5: 6.5,
  check_knight_v4: 5.5,
  check_knight_v5: 5.0,
  check_queen_v4: 5.3,
  check_queen_v5: 5.5,
  check_general_v4: 5.3,
  check_general_v5: 5.5,
  player_check_v4: 5.4,
  player_check_v5: 5.4,
  calc_offer_v4: 8.5,
  calc_offer_v5: 7.8,
  calc_showing_v9: 5.4,
  calc_showing_v10: 5.3,
  calc_pure_v4: 6.4,
  calc_pure_v5: 6.3,
  wrong_hang_queen_v4: 5.4,
  wrong_hang_queen_v5: 5.8,
  wrong_hang_rook_v4: 5.6,
  wrong_hang_rook_v5: 5.4,
  wrong_hang_minor_v4: 5.7,
  wrong_hang_minor_v5: 5.5,
  wrong_walk_mate_v4: 5.6,
  wrong_walk_mate_v5: 5.4,
  wrong_missed_tactic_v4: 5.4,
  wrong_missed_tactic_v5: 5.3,
  wrong_positional_v4: 5.5,
  wrong_positional_v5: 5.8,
  wrong_better_alt_v4: 5.6,
  wrong_better_alt_v5: 5.4,
  undo_done_v4: 5.4,
  undo_done_v5: 6.6,
  alt_shown_v4: 5.3,
  alt_shown_v5: 5.7,
  hesitate_hint_v7: 8.5,
  hesitate_hint_v8: 9.2,
  hint_shown_v4: 5.2,
  hint_shown_v5: 5.7,
  warn_mate_v4: 5.8,
  warn_mate_v5: 6.7,
  warn_double_v4: 5.5,
  warn_double_v5: 5.7,
  warn_fork_2step_v4: 5.6,
  warn_fork_2step_v5: 4.6,
  warn_pawn_promo_v4: 5.5,
  warn_pawn_promo_v5: 5.7,
  warn_king_file_v4: 5.4,
  warn_king_file_v5: 5.7,
  watch_queen_v4: 5.2,
  watch_queen_v5: 5.1,
  watch_rook_v4: 5.9,
  watch_rook_v5: 5.1,
  watch_bishop_v4: 5.6,
  watch_bishop_v5: 5.2,
  watch_knight_v4: 5.5,
  watch_knight_v5: 5.3,
  promotion_v4: 6.0,
  promotion_v5: 5.8,
  capture_queen_v4: 5.3,
  capture_queen_v5: 5.2,
  capture_rook_v4: 5.5,
  capture_rook_v5: 5.4,
  capture_minor_v4: 4.1,
  capture_minor_v5: 6.0,
  lost_queen_v4: 8.4,
  lost_queen_v5: 8.4,
  castled_v4: 5.4,
  castled_v5: 4.4,
  trial_confirm_1_v4: 5.5,
  trial_confirm_1_v5: 5.7,
  trial_confirm_2_v4: 5.7,
  trial_confirm_2_v5: 5.1,
  wrong_distracted_v4: 5.6,
  wrong_distracted_v5: 5.8,
  tree_browse_v18: 4.5,
  tree_browse_v19: 4.5,
  new_match_v4: 9.3,
  new_match_v5: 9.7,
  resign_v4: 7.5,
  resign_v5: 7.5,
  save_game_v4: 6.1,
  save_game_v5: 7.3,
  load_game_v4: 6.4,
  load_game_v5: 6.6,
  level_beginner_v4: 6.6,
  level_beginner_v5: 6.6,
  level_intermediate_v4: 6.9,
  level_intermediate_v5: 6.7,
  level_advanced_v4: 6.7,
  level_advanced_v5: 6.5,
  level_master_v4: 6.8,
  level_master_v5: 7.0,
  level_grandmaster_v4: 7.4,
  level_grandmaster_v5: 6.4,
  clock_timeout_v4: 6.1,
  clock_timeout_v5: 6.0,
  clock_remind_v4: 7.1,
  clock_remind_v5: 7.3,
  clock_remind_v6: 6.9,
  angel_modal_on_v4: 8.9,
  angel_modal_on_v5: 9.5,
  angel_modal_off_v4: 7.8,
  angel_modal_off_v5: 7.5,
  angel_muted_v4: 7.0,
  angel_muted_v5: 7.2,
  thank_jan_v4: 8.6,
  thank_jan_v5: 7.9,
  ask_promotion_v4: 6.6,
  ask_promotion_v5: 9.9,
};

/**
 * Exact acoustic timestamps (in seconds) measured directly from `/public/voices/female/*.mp3`
 * (using silence-interval segmentation + syllable alignment) for every spoken `"you"`,
 * `"me"` / `"I"`, and `"button"` / `"Show Hint"` / `"Undo"` / `"confirm"` focal word across all bundled voice clips.
 */
export const ACOUSTIC_CLIP_CUE_WORDS: Partial<
  Record<VoiceClipId, Partial<Record<AngelEscapeCueKey, number>>>
> = {
  intro_v1: { point_me: 1.24, point_you: 4.93 },
  intro_v2: { point_you: 3.9 },
  intro_v3: { point_you: 2.59 },
  checkmate_lose_v1: { point_you: 1.63 },
  checkmate_lose_v2: { point_you: 2.34, point_me: 4.59 },
  checkmate_lose_v3: { point_you: 1.95 },
  checkmate_lose_constructed_v1: { push_button: 3.9 },
  checkmate_lose_constructed_v2: { push_button: 3.9 },
  checkmate_lose_constructed_v3: { push_button: 3.9 },
  check_knight_v1: { point_you: 2.29 },
  check_knight_v2: { point_me: 0.31, point_you: 0.87 },
  check_general_v3: { point_me: 0.3 },
  player_check_v1: { point_me: 2.72 },
  player_check_v2: { point_you: 2.13 },
  player_check_v3: { point_me: 3.28 },
  calc_offer_v1: { point_me: 0.84, point_you: 6.08 },
  calc_offer_v2: { point_me: 0.61 },
  calc_offer_v3: { point_me: 3.08, point_you: 3.31 },
  undo_done_v1: { point_you: 6.27 },
  undo_done_v3: { point_me: 0.3 },
  alt_shown_v1: { point_you: 5.51 },
  hesitate_hint_v1: { point_me: 1.27, point_you: 1.97, push_button: 5.86 },
  hesitate_hint_v2: { point_me: 1.53, push_button: 3.19, point_you: 4.22 },
  hesitate_hint_v3: { push_button: 2.0, point_you: 2.66, point_me: 3.05 },
  hesitate_hint_v4: { push_button: 0.65, point_you: 1.68 },
  hesitate_hint_v5: { point_you: 1.48 },
  hesitate_hint_v6: { point_you: 0.96 },
  hint_shown_v2: { point_me: 0.31 },
  hint_shown_v3: { point_you: 3.84 },
  warn_mate_v1: { point_me: 2.67 },
  warn_mate_v2: { point_me: 0.31 },
  warn_fork_2step_v2: { point_me: 0.32 },
  warn_pawn_promo_v2: { point_me: 0.32 },
  warn_king_file_v2: { point_me: 0.33 },
  watch_queen_v2: { point_me: 2.48 },
  watch_rook_v3: { point_me: 0.31, point_you: 2.26 },
  watch_bishop_v2: { point_me: 0.32 },
  watch_knight_v1: { point_me: 2.44 },
  watch_knight_v3: { point_me: 0.32 },
  capture_queen_v2: { point_me: 0.56 },
  capture_rook_v1: { point_me: 0.16 },
  capture_minor_v2: { point_you: 3.36 },
  lost_queen_v1: { point_you: 0.44 },
  lost_queen_v2: { point_me: 2.65 },
  lost_queen_v3: { point_you: 0.22 },
  castled_v1: { point_me: 2.61 },
  castled_v3: { point_me: 0.31 },
  trial_confirm_1_v1: { point_you: 0.42, push_button: 3.14, point_me: 5.26 },
  trial_confirm_1_v2: { push_button: 1.49, point_you: 2.07, point_me: 4.54 },
  trial_confirm_1_v3: { push_button: 1.92, point_you: 2.51 },
  trial_confirm_2_v1: { point_you: 0.42, push_button: 3.57, point_me: 5.17 },
  trial_confirm_2_v2: { push_button: 1.11, point_you: 1.66, point_me: 4.22 },
  trial_confirm_2_v3: { push_button: 2.53, point_me: 2.96 },
  tree_browse_v1: { point_me: 0.85, push_button: 9.12 },
  tree_browse_v2: { point_me: 1.35, push_button: 7.08 },
  tree_browse_v3: { push_button: 4.65 },
  resign_v1: { push_button: 6.1 },
  resign_v2: { push_button: 6.0 },
  resign_v4: { point_you: 0.48, push_button: 5.45 },
  save_game_v1: { point_me: 1.2, point_you: 4.65, push_button: 6.54 },
  save_game_v2: { point_me: 1.41, point_you: 4.05 },
  save_game_v3: { point_you: 3.94 },
  load_game_v1: { point_you: 2.96, point_me: 3.75, push_button: 5.2 },
  load_game_v2: { point_you: 3.73, point_me: 4.21 },
  level_beginner_v1: { point_me: 2.13, point_you: 4.63 },
  level_beginner_v2: { point_me: 1.82, point_you: 2.98 },
  level_beginner_v3: { point_me: 3.25 },
  level_intermediate_v1: { point_me: 1.72, point_you: 6.07 },
  level_intermediate_v2: { point_me: 4.87 },
  level_advanced_v1: { point_me: 2.19 },
  level_advanced_v3: { point_you: 4.17 },
  level_master_v1: { point_me: 2.14, point_you: 6.08 },
  level_master_v2: { point_me: 2.23 },
  level_grandmaster_v1: { point_me: 6.98 },
  level_grandmaster_v2: { point_me: 2.84, point_you: 6.52 },
  level_grandmaster_v3: { point_me: 2.35 },
  clock_timeout_v1: { push_button: 6.29, point_you: 7.1, point_me: 8.46 },
  clock_timeout_v2: { push_button: 6.08, point_you: 6.98 },
  clock_timeout_v3: { point_you: 4.15, point_me: 5.02 },
  angel_modal_on_v1: { point_you: 3.9 },
  angel_modal_on_v2: { point_me: 1.24, point_you: 4.7 },
  angel_modal_on_v3: { point_you: 2.59 },
  angel_modal_off_v1: { point_me: 0.3, point_you: 2.95 },
  angel_modal_off_v2: { point_me: 0.2, point_you: 1.7 },
  angel_modal_off_v3: { point_you: 2.12 },
  angel_muted_v1: { point_you: 0.95, point_me: 1.45 },
  angel_muted_v2: { point_you: 0.95, point_me: 1.45 },
  angel_muted_v3: { point_you: 0.95, point_me: 1.45 },
  ask_promotion_v1: { point_me: 4.5, point_you: 5.9 },
  ask_promotion_v2: { point_me: 4.1 },
  ask_promotion_v3: { point_me: 2.3, point_you: 3.3 },
};

/**
 * Built-in static group-level video overrides (Groups 1–9).
 */
export const ANGEL_GROUP_VIDEO_MAP: Partial<Record<AngelExpressionGroup, string>> = {};

/**
 * Built-in locked per-saying video defaults (exact CommentaryCaseId).
 */
export const ANGEL_CASE_VIDEO_MAP: Partial<Record<CommentaryCaseId, string>> = {
  intro: '/assets/aistudio/angel_case_intro.mp4',
  opening: '/assets/aistudio/builtin_opening.mp4',
  tree_browse: '/assets/aistudio/angel_case_tree_browse.mp4',
  castled: '/assets/aistudio/angel_case_castled.mp4',
  calc_offer: '/assets/aistudio/angel_case_calc_offer.mp4',
  calc_pure: '/assets/aistudio/angel_case_calc_pure.mp4',
  calc_showing: '/assets/aistudio/angel_case_calc_showing.mp4',
  checkmate_lose: '/assets/aistudio/angel_case_checkmate_lose.mp4',
  checkmate_lose_constructed: '/assets/aistudio/angel_case_checkmate_lose_constructed.mp4',
  checkmate_win: '/assets/aistudio/angel_case_checkmate_win.mp4',
  draw: '/assets/aistudio/angel_case_draw.mp4',
  lost_queen: '/assets/aistudio/angel_case_lost_queen.mp4',
  new_match: '/assets/aistudio/angel_case_new_match.mp4',
  seduction: '/assets/aistudio/angel_case_seduction.mp4',
  stalemate: '/assets/aistudio/angel_case_stalemate.mp4',
  trial_confirm_1: '/assets/aistudio/angel_case_trial_confirm_1.mp4',
  trial_confirm_2: '/assets/aistudio/angel_case_trial_confirm_2.mp4',
  undo_done: '/assets/aistudio/angel_case_undo_done.mp4',
  warn_double: '/assets/aistudio/angel_case_warn_double.mp4',
  warn_fork_2step: '/assets/aistudio/angel_case_warn_fork_2step.mp4',
  warn_king_file: '/assets/aistudio/angel_case_warn_king_file.mp4',
  warn_mate: '/assets/aistudio/angel_case_warn_mate.mp4',
  warn_pawn_promo: '/assets/aistudio/angel_case_warn_pawn_promo.mp4',
  watch_bishop: '/assets/aistudio/angel_case_watch_bishop.mp4',
  resign: '/assets/aistudio/builtin_resign.mp4',
  save_game: '/assets/aistudio/builtin_save_game.mp4',
  load_game: '/assets/aistudio/builtin_load_game.mp4',
  level_beginner: '/assets/aistudio/builtin_level_beginner.mp4',
  level_intermediate: '/assets/aistudio/builtin_level_intermediate.mp4',
  level_advanced: '/assets/aistudio/builtin_level_advanced.mp4',
  level_master: '/assets/aistudio/builtin_level_master.mp4',
  level_grandmaster: '/assets/aistudio/builtin_level_grandmaster.mp4',
  clock_timeout: '/assets/aistudio/builtin_clock_timeout.mp4',
  clock_remind: '/assets/aistudio/builtin_hesitate_hint.mp4',
  promotion: '/assets/aistudio/builtin_promotion.mp4',
  ask_promotion: '/assets/aistudio/builtin_promotion.mp4',
  angel_modal_on: '/assets/aistudio/angel_case_angel_modal_on.mp4',
  angel_modal_off: '/assets/aistudio/angel_case_angel_modal_off.mp4',
  angel_muted: '/assets/aistudio/angel_case_angel_muted.mp4',
  hesitate_hint: '/assets/aistudio/builtin_hesitate_hint.mp4',
  thank_jan: '/assets/aistudio/builtin_thank_jan.mp4',
};

export const ANGEL_SEDUCTION_AUDIO_SRC = '/assets/aistudio/Chess_Angle_2f568dfd.mp3';
export const ANGEL_UDO_BARK_AUDIO_SRC = '/assets/aistudio/udo_bark.mp3';

export const ANGEL_LOCKED_IDLE_VARIANTS: Readonly<Record<string, string>> = {
  idle_1: ANGEL_IDLE_LISTENING_VIDEO_SRC,
  idle_2: '/assets/aistudio/angel_idle_idle_2.mp4',
  idle_3: '/assets/aistudio/angel_idle_idle_3.mp4',
  idle_4: '/assets/aistudio/angel_idle_idle_4.mp4',
  idle_5: '/assets/aistudio/angel_idle_idle_5.mp4',
  idle_6: '/assets/aistudio/angel_idle_idle_6.mp4',
  idle_7: '/assets/aistudio/angel_idle_idle_7.mp4',
};

export const ANGEL_LOCKED_CASES: Readonly<Partial<Record<AnyCaseSlotKey, string>>> = {
  ...ANGEL_CASE_VIDEO_MAP,
  intro_2: '/assets/aistudio/waving_hello_abc4f35b.mp4',
  checkmate_lose_2: '/assets/aistudio/angel_case_checkmate_lose_2.mp4',
  seduction_2: '/assets/aistudio/angel_case_seduction_2.mp4',
  seduction_3: '/assets/aistudio/angel_case_seduction_3.mp4',
  seduction_4: '/assets/aistudio/builtin_seduction_4.mp4',
  seduction_5: '/assets/aistudio/builtin_seduction_5.mp4',
  seduction_6: '/assets/aistudio/builtin_seduction_6.mp4',
  undo_done_2: '/assets/aistudio/angel_case_undo_done_2.mp4',
  undo_done_3: '/assets/aistudio/angel_case_undo_done_3.mp4',
  undo_done_4: '/assets/aistudio/angel_case_undo_done_4.mp4',
  ask_promotion_2: '/assets/aistudio/angel_case_ask_promotion_2.mp4',
  warn_fork_2step_2: '/assets/aistudio/angel_case_warn_fork_2step_2.mp4',
};

export const ANGEL_LOCKED_ESCAPES: Readonly<Partial<Record<AngelEscapeSlotKey, string>>> = {
  point_you: '/assets/aistudio/angel_escape_point_you.mp4',
  point_you_2: '/assets/aistudio/angel_escape_point_you_2.mp4',
  point_you_3: '/assets/aistudio/angel_escape_point_you_3.mp4',
  point_you_5: '/assets/aistudio/angel_escape_point_you_5.mp4',
  point_you_6: '/assets/aistudio/angel_escape_point_you_6.mp4',
  point_me: '/assets/aistudio/angel_escape_point_me.mp4',
  point_me_2: '/assets/aistudio/angel_escape_point_me_2.mp4',
  point_me_3: '/assets/aistudio/angel_escape_point_me_3.mp4',
  push_button: '/assets/aistudio/angel_escape_push_button.mp4',
  push_button_2: '/assets/aistudio/angel_escape_push_button_2.mp4',
};

const CASE_TO_GROUP: Record<CommentaryCaseId, AngelExpressionGroup> = {
  // 1. Warm Welcome, Opening & Calm Play
  intro: 'welcome',
  opening: 'welcome',
  castled: 'welcome',

  // 2. Search-Tree Explanation & Calm Simulation Browsing
  tree_browse: 'explaining',
  calc_offer: 'explaining',
  calc_showing: 'explaining',
  trial_confirm_1: 'explaining',
  trial_confirm_2: 'explaining',
  calc_pure: 'explaining',

  // 3. Distraction / Gentle Scolding & Offering Undo
  wrong_distracted: 'distracted',
  wrong_walk_mate: 'distracted',
  wrong_hang_queen: 'distracted',
  wrong_hang_rook: 'distracted',
  wrong_hang_minor: 'distracted',
  wrong_missed_tactic: 'distracted',
  wrong_positional: 'distracted',
  wrong_better_alt: 'distracted',

  // 4. Encouraging Hints, Pawn Promotion Choice, Clock Reminders & Rewind Guidance
  ask_promotion: 'helpful',
  hesitate_hint: 'helpful',
  hint_shown: 'helpful',
  undo_done: 'helpful',
  alt_shown: 'helpful',
  clock_remind: 'helpful',

  // 5. Tactical Warnings & Direct Threats
  warn_mate: 'warning',
  warn_double: 'warning',
  warn_fork_2step: 'warning',
  warn_pawn_promo: 'warning',
  warn_king_file: 'warning',
  watch_queen: 'warning',
  watch_rook: 'warning',
  watch_bishop: 'warning',
  watch_knight: 'warning',

  // 6. Confident Attack, Captures & Checks
  check_queen: 'attack',
  check_knight: 'attack',
  check_general: 'attack',
  capture_queen: 'attack',
  capture_rook: 'attack',
  capture_minor: 'attack',
  promotion: 'attack',

  // 7. Impressed / Surprised by Player's Move
  seduction: 'impressed',
  player_check: 'impressed',
  lost_queen: 'impressed',
  checkmate_lose: 'impressed',
  checkmate_lose_constructed: 'impressed',
  checkmate_undo_remind: 'impressed',

  // 8. Game Over — Victory or Peaceful Draw
  checkmate_win: 'ending',
  stalemate: 'ending',
  draw: 'ending',

  // 9. Menu Buttons, Angel Modal, Thinking Levels & Chess Clock Time-Over
  thank_jan: 'controls',
  angel_modal_on: 'controls',
  angel_modal_off: 'controls',
  angel_muted: 'controls',
  new_match: 'controls',
  resign: 'controls',
  save_game: 'controls',
  load_game: 'controls',
  clock_timeout: 'controls',
  level_beginner: 'controls',
  level_intermediate: 'controls',
  level_advanced: 'controls',
  level_master: 'controls',
  level_grandmaster: 'controls',
};

export interface AngelStudioCaseSpec {
  caseId: CommentaryCaseId;
  sampleClipId: VoiceClipId;
  sampleText: string;
  v2ClipId: VoiceClipId;
  v2Text: string;
  v3ClipId: VoiceClipId;
  v3Text: string;
  talkSec: number;
  v2Sec: number;
  v3Sec: number;
  extraVariants?: Array<{
    ordinal: string;
    clipId: VoiceClipId;
    text: string;
    sec: number;
  }>;
}

export interface AngelStudioGroupSpec {
  id: AngelExpressionGroup;
  number: number;
  title: string;
  minTalkSec: number;
  maxTalkSec: number;
  cases: AngelStudioCaseSpec[];
}

function makeCaseItem(caseId: CommentaryCaseId): AngelStudioCaseSpec {
  const v1Id = `${caseId}_v1` as VoiceClipId;
  const v2Id = `${caseId}_v2` as VoiceClipId;
  const v3Id = `${caseId}_v3` as VoiceClipId;
  const extraVariants: Array<{
    ordinal: string;
    clipId: VoiceClipId;
    text: string;
    sec: number;
  }> = [];
  const extraDefs: ReadonlyArray<readonly [string, string]> = [
    ['4th', 'v4'],
    ['5th', 'v5'],
    ['6th', 'v6'],
    ['7th', 'v7'],
    ['8th', 'v8'],
  ];
  for (const [ordinal, suffix] of extraDefs) {
    const clipKey = `${caseId}_${suffix}` as VoiceClipId;
    const text = CLIP_TEXT[clipKey];
    if (text) {
      extraVariants.push({
        ordinal,
        clipId: clipKey,
        text,
        sec: VOICE_CLIP_DURATION_SEC[clipKey] ?? 3.0,
      });
    }
  }
  return {
    caseId,
    sampleClipId: v1Id,
    sampleText: CLIP_TEXT[v1Id] || caseId,
    v2ClipId: v2Id,
    v2Text: CLIP_TEXT[v2Id] || CLIP_TEXT[v1Id] || caseId,
    v3ClipId: v3Id,
    v3Text: CLIP_TEXT[v3Id] || CLIP_TEXT[v1Id] || caseId,
    talkSec: VOICE_CLIP_DURATION_SEC[v1Id] ?? 5.0,
    v2Sec: VOICE_CLIP_DURATION_SEC[v2Id] ?? 4.0,
    v3Sec: VOICE_CLIP_DURATION_SEC[v3Id] ?? 3.5,
    ...(extraVariants.length > 0 ? { extraVariants } : {}),
  };
}

function makeGroupSpec(
  id: AngelExpressionGroup,
  number: number,
  title: string,
  caseIds: CommentaryCaseId[],
): AngelStudioGroupSpec {
  const cases = caseIds.map(makeCaseItem);
  const v1Secs = cases.map((c) => c.talkSec);
  return {
    id,
    number,
    title,
    minTalkSec: Math.min(...v1Secs),
    maxTalkSec: Math.max(...v1Secs),
    cases,
  };
}

export const ANGEL_VIDEO_STUDIO_GROUPS: AngelStudioGroupSpec[] = [
  makeGroupSpec('welcome', 1, 'Warm Welcome, Opening & Calm Play', [
    'intro',
    'opening',
    'castled',
  ]),
  makeGroupSpec('explaining', 2, 'Search-Tree Explanation & Calm Simulation Browsing', [
    'tree_browse',
    'calc_offer',
    'calc_showing',
    'trial_confirm_1',
    'trial_confirm_2',
    'calc_pure',
  ]),
  makeGroupSpec('distracted', 3, 'Distraction / Gentle Warning & Undo Offer', [
    'wrong_distracted',
    'wrong_walk_mate',
    'wrong_hang_queen',
    'wrong_hang_rook',
    'wrong_hang_minor',
    'wrong_missed_tactic',
    'wrong_positional',
    'wrong_better_alt',
  ]),
  makeGroupSpec('helpful', 4, 'Encouraging Hints, Pawn Promotion Choice, Clock Reminders & Rewind Guidance', [
    'ask_promotion',
    'hesitate_hint',
    'hint_shown',
    'undo_done',
    'alt_shown',
    'clock_remind',
  ]),
  makeGroupSpec('warning', 5, 'Tactical Warnings & Direct Piece Threats', [
    'warn_mate',
    'warn_double',
    'warn_fork_2step',
    'warn_pawn_promo',
    'warn_king_file',
    'watch_queen',
    'watch_rook',
    'watch_bishop',
    'watch_knight',
  ]),
  makeGroupSpec('attack', 6, 'Confident Attack, Captures & Checks', [
    'check_queen',
    'check_knight',
    'check_general',
    'capture_queen',
    'capture_rook',
    'capture_minor',
    'promotion',
  ]),
  makeGroupSpec('impressed', 7, "Impressed / Surprised by Player's Move", [
    'seduction',
    'player_check',
    'lost_queen',
    'checkmate_lose',
    'checkmate_lose_constructed',
    'checkmate_undo_remind',
  ]),
  makeGroupSpec('ending', 8, 'Game Over — Victory or Peaceful Draw', [
    'checkmate_win',
    'stalemate',
    'draw',
  ]),
  makeGroupSpec('controls', 9, 'Menu Buttons, Angel Modal, Voice Mute, Thinking Levels & Clock Time-Over', [
    'thank_jan',
    'angel_modal_on',
    'angel_modal_off',
    'angel_muted',
    'new_match',
    'resign',
    'save_game',
    'load_game',
    'clock_timeout',
    'level_beginner',
    'level_intermediate',
    'level_advanced',
    'level_master',
    'level_grandmaster',
  ]),
];

const LIP_SYNC_STORAGE_KEY = 'chess_angel_lipsync_rules_v1';
const CASE_CUE_STORAGE_KEY = 'chess_angel_case_cues_v1';
const VIDEO_MAX_PLAYS_STORAGE_KEY = 'chess_angel_video_max_plays_v3';
const VIDEO_PLAY_TO_END_STORAGE_KEY = 'chess_angel_video_play_to_end_v2';
const DOG_RUN_JUMP_SEC_STORAGE_KEY = 'chess_angel_dog_run_jump_sec_v3';
const DOG_RUN_EXIT_PX_STORAGE_KEY = 'chess_angel_dog_run_exit_px_v1';

// In-memory Video Studio unlock flag (unlocked by 5-click gesture on game title — hidden from regular players)
let studioSessionUnlocked = false;
const studioAuthListeners = new Set<() => void>();

function notifyStudioAuthListeners(): void {
  studioAuthListeners.forEach((fn) => {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  });
}

let studioBearerToken: string | null = null;

export function isStudioDeveloperUnlocked(): boolean {
  return IS_VIDEO_STUDIO_DEV_ENV && studioSessionUnlocked && Boolean(studioBearerToken);
}

export function subscribeStudioDeveloperAuth(listener: () => void): () => void {
  studioAuthListeners.add(listener);
  return () => {
    studioAuthListeners.delete(listener);
  };
}

export function unlockStudioDeveloperSession(token?: string): void {
  if (!IS_VIDEO_STUDIO_DEV_ENV) return;
  if (typeof token === 'string' && token.length >= 32) {
    studioBearerToken = token;
  }
  if (studioBearerToken && !studioSessionUnlocked) {
    studioSessionUnlocked = true;
    notifyStudioAuthListeners();
  }
}

export function logoutStudioDeveloperSession(): void {
  const tokenToRevoke = studioBearerToken;
  studioBearerToken = null;
  if (studioSessionUnlocked) {
    studioSessionUnlocked = false;
    notifyStudioAuthListeners();
  }
  if (IS_VIDEO_STUDIO_DEV_ENV && tokenToRevoke) {
    fetch('/api/studio-auth/logout', {
      method: 'POST',
      headers: {
        'X-Requested-With': 'ChessAngelVideoStudio',
        Authorization: `Bearer ${tokenToRevoke}`,
      },
    }).catch(() => {});
  }
}

export interface StudioAuthStatus {
  configured: boolean;
  source: 'env' | 'claimed' | 'unconfigured';
  authenticated: boolean;
}

export async function fetchStudioAuthStatus(): Promise<StudioAuthStatus | null> {
  if (!IS_VIDEO_STUDIO_DEV_ENV) return null;
  try {
    const res = await fetch('/api/studio-auth/status', {
      method: 'GET',
      cache: 'no-store',
      headers: buildStudioAuthHeaders(),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<StudioAuthStatus>;
    return {
      configured: Boolean(data.configured),
      source:
        data.source === 'env' || data.source === 'claimed' || data.source === 'unconfigured'
          ? data.source
          : 'unconfigured',
      authenticated: Boolean(data.authenticated),
    };
  } catch {
    return null;
  }
}

export async function setupStudioDeveloperPassword(
  password: string,
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  if (!IS_VIDEO_STUDIO_DEV_ENV) {
    return { ok: false, error: 'Developer mode is unavailable.' };
  }
  try {
    const res = await fetch('/api/studio-auth/setup', {
      method: 'POST',
      headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ password }),
    });
    const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
    if (!res.ok || !data.token) {
      return { ok: false, error: data.error || 'Could not configure developer password.' };
    }
    unlockStudioDeveloperSession(data.token);
    return { ok: true, token: data.token };
  } catch {
    return { ok: false, error: 'Network error while setting developer password.' };
  }
}

export async function verifyStudioDeveloperPassword(
  password: string,
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  if (!IS_VIDEO_STUDIO_DEV_ENV) {
    return { ok: false, error: 'Developer mode is unavailable.' };
  }
  try {
    const res = await fetch('/api/studio-auth/login', {
      method: 'POST',
      headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ password }),
    });
    const data = (await res.json().catch(() => ({}))) as { token?: string; error?: string };
    if (!res.ok || !data.token) {
      return { ok: false, error: data.error || 'Incorrect developer password.' };
    }
    unlockStudioDeveloperSession(data.token);
    return { ok: true, token: data.token };
  } catch {
    return { ok: false, error: 'Network error while verifying developer password.' };
  }
}

export function buildStudioAuthHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    ...(extra || {}),
    'X-Requested-With': 'ChessAngelVideoStudio',
    ...(studioBearerToken ? { Authorization: `Bearer ${studioBearerToken}` } : {}),
  };
}

export function handleUnauthorizedStudioResponse(res: Response): void {
  if (res.status === 401 && (studioSessionUnlocked || studioBearerToken)) {
    studioBearerToken = null;
    studioSessionUnlocked = false;
    notifyStudioAuthListeners();
  }
}

function readStoredLipSyncFallback(): AngelLipSyncConfig {
  if (typeof window === 'undefined' || !isStudioDeveloperUnlocked()) {
    return { defaultEnabled: true, groups: {}, cases: {} };
  }
  try {
    const raw = window.localStorage.getItem(LIP_SYNC_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AngelLipSyncConfig>;
      return {
        defaultEnabled: parsed.defaultEnabled !== false,
        groups: parsed.groups || {},
        cases: parsed.cases || {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return { defaultEnabled: true, groups: {}, cases: {} };
}

function saveStoredLipSyncFallback(cfg: AngelLipSyncConfig): void {
  if (typeof window === 'undefined' || !isStudioDeveloperUnlocked()) return;
  try {
    window.localStorage.setItem(LIP_SYNC_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}

function readStoredCaseCuesFallback(): AngelCaseEscapeCuesMap {
  if (typeof window === 'undefined' || !isStudioDeveloperUnlocked()) return {};
  try {
    const raw = window.localStorage.getItem(CASE_CUE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AngelCaseEscapeCuesMap;
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function saveStoredCaseCuesFallback(cues: AngelCaseEscapeCuesMap): void {
  if (typeof window === 'undefined' || !isStudioDeveloperUnlocked()) return;
  try {
    window.localStorage.setItem(CASE_CUE_STORAGE_KEY, JSON.stringify(cues));
  } catch {
    // ignore storage errors
  }
}

function readStoredVideoMaxPlaysFallback(): Record<string, number> {
  const base: Record<string, number> = { ...DEFAULT_VIDEO_MAX_PLAYS };
  if (typeof window === 'undefined' || !isStudioDeveloperUnlocked()) return base;
  try {
    const raw = window.localStorage.getItem(VIDEO_MAX_PLAYS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'number' && Number.isFinite(v) && (v === -1 || v >= 0)) {
            base[k] = Math.floor(v);
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return base;
}

function saveStoredVideoMaxPlaysFallback(maxPlays: Record<string, number>): void {
  if (typeof window === 'undefined' || !isStudioDeveloperUnlocked()) return;
  try {
    window.localStorage.setItem(VIDEO_MAX_PLAYS_STORAGE_KEY, JSON.stringify(maxPlays));
  } catch {
    // ignore storage errors
  }
}

function readStoredVideoPlayToEndFallback(): Record<string, boolean> {
  const base: Record<string, boolean> = { ...DEFAULT_VIDEO_PLAY_TO_END };
  if (typeof window === 'undefined' || !isStudioDeveloperUnlocked()) return base;
  try {
    const raw = window.localStorage.getItem(VIDEO_PLAY_TO_END_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === 'boolean') {
            base[k] = v;
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }
  return base;
}

function saveStoredVideoPlayToEndFallback(playToEndMap: Record<string, boolean>): void {
  if (typeof window === 'undefined' || !isStudioDeveloperUnlocked()) return;
  try {
    window.localStorage.setItem(VIDEO_PLAY_TO_END_STORAGE_KEY, JSON.stringify(playToEndMap));
  } catch {
    // ignore storage errors
  }
}

// Pre-bundled video registry & calibrated metadata (baked directly into the JS bundle and kept in sync via /api/angel-videos & /assets/aistudio/angel_video_map.json)
let runtimeOverrides: AngelVideoMapPayload = {
  idle: ANGEL_IDLE_LISTENING_VIDEO_SRC,
  idleVariants: { ...ANGEL_LOCKED_IDLE_VARIANTS },
  defaultSpeaking: ANGEL_DEFAULT_SPEAKING_VIDEO_SRC,
  mouseIdle: ANGEL_MOUSE_IDLE_SLEEP_VIDEO_SRC,
  mouseIdleWake: ANGEL_MOUSE_IDLE_WAKE_VIDEO_SRC,
  groups: {},
  cases: { ...ANGEL_LOCKED_CASES },
  escapes: { ...ANGEL_LOCKED_ESCAPES },
  escapeEnabled: { point_you: true, point_me: true, push_button: true },
  caseEscapeCues: {
    lost_queen: { point_you: 'off', point_me: 'off' },
    trial_confirm_1: { point_you: 'off', point_me: 'off' },
    trial_confirm_2: { point_you: 'off', point_me: 'off' },
    tree_browse: { point_you: 'off', point_me: 'off' },
    calc_offer: { point_you: 'off', point_me: 'off' },
    calc_showing: { point_me: 'off' },
    warn_mate: { point_me: 'off' },
    checkmate_lose: { point_you: 'off', point_me: 'off' },
    seduction: { point_you: 'off', point_me: 'off', push_button: 'off' },
    thank_jan: { point_you: 'off', point_me: 'off', push_button: 'off' },
    angel_muted: { point_you: 'off', point_me: 'off', push_button: 'off' },
    ...readStoredCaseCuesFallback(),
  },
  videoMaxPlays: readStoredVideoMaxPlaysFallback(),
  videoPlayToEnd: {
    'case:seduction': true,
    'case:seduction_2': true,
    'case:seduction_3': true,
    'case:seduction_4': true,
    'case:seduction_5': true,
    'case:seduction_6': true,
    'case:checkmate_lose': true,
    'case:checkmate_lose_2': true,
    'case:checkmate_lose_constructed': true,
    'case:lost_queen': true,
    'case:trial_confirm_1': true,
    'case:trial_confirm_2': true,
    'case:calc_pure': true,
    'case:intro': true,
    'case:intro_2': true,
    'case:opening': true,
    'case:castled': true,
    'case:calc_offer': true,
    'case:new_match': true,
    'case:tree_browse': false,
    'case:calc_showing': true,
    'case:warn_fork_2step': true,
    'case:warn_fork_2step_2': true,
    'case:warn_mate': true,
    'case:undo_done': true,
    'case:undo_done_2': true,
    'case:undo_done_3': true,
    'case:undo_done_4': true,
    'case:angel_modal_on': true,
    'case:angel_modal_off': true,
    'case:angel_muted': true,
    'case:wrong_distracted': true,
    'case:wrong_missed_tactic': true,
    'case:hesitate_hint': true,
    'case:resign': true,
    'case:thank_jan': true,
    'case:ask_promotion': true,
    'case:ask_promotion_2': true,
    'special:dog_run': true,
    'special:dance_stars': true,
    ...readStoredVideoPlayToEndFallback(),
  },
  dogRunVideo: ANGEL_DOG_RUN_VIDEO_SRC,
  dogRunJumpSec: 6.2,
  dogRunExitYPx: DEFAULT_DOG_RUN_EXIT_Y_PX,
  dogRunExitXPx: DEFAULT_DOG_RUN_EXIT_X_PX,
  openingFlowchartStartSec: DEFAULT_OPENING_FLOWCHART_START_SEC,
  openingFlowchartDensity: DEFAULT_OPENING_FLOWCHART_DENSITY,
  calcPureTreeOffsetX: DEFAULT_CALC_PURE_TREE_OFFSET_X,
  calcPureTreeOffsetY: DEFAULT_CALC_PURE_TREE_OFFSET_Y,
  calcPureTreeDensity: DEFAULT_CALC_PURE_TREE_DENSITY,
  angelBgTransparency: DEFAULT_ANGEL_BG_TRANSPARENCY,
  danceStarsVideo: ANGEL_DANCE_STARS_VIDEO_SRC,
  lipSync: {
    defaultEnabled: true,
    groups: {},
    cases: { seduction: 'off', thank_jan: 'off', angel_muted: 'off' },
  },
  videoDurations: {
    '/assets/aistudio/angel_case_angel_modal_off.mp4': 12.1,
    '/assets/aistudio/angel_case_angel_modal_on.mp4': 9.1,
    '/assets/aistudio/angel_case_angel_muted.mp4': 7.1,
    '/assets/aistudio/angel_case_ask_promotion_2.mp4': 10.1,
    '/assets/aistudio/angel_case_calc_offer.mp4': 9.1,
    '/assets/aistudio/angel_case_calc_pure.mp4': 8.1,
    '/assets/aistudio/angel_case_calc_showing.mp4': 5.1,
    '/assets/aistudio/angel_case_castled.mp4': 5.1,
    '/assets/aistudio/angel_case_checkmate_win.mp4': 7.1,
    '/assets/aistudio/angel_case_checkmate_win_2.mp4': 6.1,
    '/assets/aistudio/angel_case_checkmate_lose.mp4': 7.1,
    '/assets/aistudio/angel_case_checkmate_lose_2.mp4': 7.1,
    '/assets/aistudio/angel_case_checkmate_lose_constructed.mp4': 7.1,
    '/assets/aistudio/angel_case_hesitate_hint_2.mp4': 7.1,
    '/assets/aistudio/angel_case_hesitate_hint_3.mp4': 7.1,
    '/assets/aistudio/angel_case_draw.mp4': 7.1,
    '/assets/aistudio/angel_case_intro.mp4': 5.1,
    '/assets/aistudio/angel_case_lost_queen.mp4': 8.1,
    '/assets/aistudio/angel_case_new_match.mp4': 10.1,
    '/assets/aistudio/angel_case_seduction.mp4': 5.1,
    '/assets/aistudio/angel_case_seduction_2.mp4': 20.1,
    '/assets/aistudio/angel_case_seduction_3.mp4': 15.1,
    '/assets/aistudio/angel_case_stalemate.mp4': 5.1,
    '/assets/aistudio/angel_case_tree_browse.mp4': 5.2,
    '/assets/aistudio/angel_case_trial_confirm_1.mp4': 5.1,
    '/assets/aistudio/angel_case_trial_confirm_2.mp4': 5.1,
    '/assets/aistudio/angel_case_undo_done.mp4': 5.1,
    '/assets/aistudio/angel_case_undo_done_2.mp4': 6.1,
    '/assets/aistudio/angel_case_undo_done_3.mp4': 7.1,
    '/assets/aistudio/angel_case_undo_done_4.mp4': 7.1,
    '/assets/aistudio/angel_case_warn_double.mp4': 5.1,
    '/assets/aistudio/angel_case_warn_fork_2step.mp4': 5.1,
    '/assets/aistudio/angel_case_warn_fork_2step_2.mp4': 5.1,
    '/assets/aistudio/angel_case_warn_king_file.mp4': 5.1,
    '/assets/aistudio/angel_case_warn_mate.mp4': 7.1,
    '/assets/aistudio/angel_case_warn_pawn_promo.mp4': 5.1,
    '/assets/aistudio/angel_case_watch_bishop.mp4': 5.1,
    '/assets/aistudio/angel_default_speaking_default.mp4': 5.3,
    '/assets/aistudio/builtin_dog_run.mp4': 8.9,
    '/assets/aistudio/angel_escape_point_you.mp4': 5.1,
    '/assets/aistudio/angel_escape_point_you_2.mp4': 5.1,
    '/assets/aistudio/angel_escape_point_you_3.mp4': 3.1,
    '/assets/aistudio/angel_escape_point_you_5.mp4': 5.1,
    '/assets/aistudio/angel_escape_point_you_6.mp4': 5.1,
    '/assets/aistudio/angel_escape_point_me.mp4': 5.1,
    '/assets/aistudio/angel_escape_point_me_2.mp4': 4.1,
    '/assets/aistudio/angel_escape_point_me_3.mp4': 3.1,
    '/assets/aistudio/angel_escape_push_button.mp4': 4.1,
    '/assets/aistudio/angel_escape_push_button_2.mp4': 3.1,
    '/assets/aistudio/angel_idle_idle_2.mp4': 5.1,
    '/assets/aistudio/angel_idle_idle_3.mp4': 5.1,
    '/assets/aistudio/angel_idle_idle_4.mp4': 5.1,
    '/assets/aistudio/angel_idle_idle_5.mp4': 5.1,
    '/assets/aistudio/angel_idle_idle_6.mp4': 5.1,
    '/assets/aistudio/angel_idle_idle_7.mp4': 5.1,
    '/assets/aistudio/just_lip_movements_e2adb314.mp4': 5.1,
    '/assets/aistudio/just_shaking_head_no_words_591ed115.mp4': 5.1,
    '/assets/aistudio/waving_hello_abc4f35b.mp4': 5.1,
    '/assets/aistudio/builtin_default_speaking.mp4': 5.3,
    '/assets/aistudio/builtin_seduction_4.mp4': 8.1,
    '/assets/aistudio/builtin_seduction_5.mp4': 12.1,
    '/assets/aistudio/builtin_seduction_6.mp4': 10.1,
    '/assets/aistudio/builtin_hesitate_hint.mp4': 9.1,
    '/assets/aistudio/builtin_escape_point_you_3.mp4': 3.1,
    '/assets/aistudio/builtin_escape_point_me_3.mp4': 3.1,
    '/assets/aistudio/builtin_new_match.mp4': 10.1,
    '/assets/aistudio/builtin_calc_offer.mp4': 9.1,
    '/assets/aistudio/builtin_opening.mp4': 10.1,
    '/assets/aistudio/builtin_resign.mp4': 8.1,
    '/assets/aistudio/builtin_thank_jan.mp4': 10.0,
    '/assets/aistudio/builtin_save_game.mp4': 6.9,
    '/assets/aistudio/builtin_load_game.mp4': 6.9,
    '/assets/aistudio/builtin_level_beginner.mp4': 6.6,
    '/assets/aistudio/builtin_level_intermediate.mp4': 6.8,
    '/assets/aistudio/builtin_level_advanced.mp4': 6.8,
    '/assets/aistudio/builtin_level_master.mp4': 6.8,
    '/assets/aistudio/builtin_level_grandmaster.mp4': 7.4,
    '/assets/aistudio/builtin_clock_timeout.mp4': 6.1,
    '/assets/aistudio/builtin_promotion.mp4': 6.1,
    '/assets/aistudio/builtin_angel_modal_on.mp4': 9.1,
    '/assets/aistudio/builtin_angel_modal_off.mp4': 12.1,
    '/assets/aistudio/builtin_mouse_idle_sleep.mp4': 8.7,
    '/assets/aistudio/builtin_mouse_wake_up.mp4': 6.6,
    '/assets/aistudio/builtin_dance_stars.mp4': 10.1,
  },
  compressionPreset: 'lossless_21',
  escapeApexes: {
    '/assets/aistudio/angel_escape_point_you.mp4': 2.4,
    '/assets/aistudio/angel_escape_point_you_2.mp4': 1.55,
    '/assets/aistudio/angel_escape_point_you_3.mp4': 1.15,
    '/assets/aistudio/angel_escape_point_you_5.mp4': 2.05,
    '/assets/aistudio/angel_escape_point_you_6.mp4': 1.15,
    '/assets/aistudio/angel_escape_point_me.mp4': 1.7,
    '/assets/aistudio/angel_escape_point_me_2.mp4': 1.2,
    '/assets/aistudio/angel_escape_point_me_3.mp4': 1.6,
    '/assets/aistudio/angel_escape_push_button.mp4': 1.4,
    '/assets/aistudio/angel_escape_push_button_2.mp4': 1.7,
    '/assets/aistudio/builtin_escape_point_you_3.mp4': 1.15,
    '/assets/aistudio/builtin_escape_point_me_3.mp4': 1.6,
  },
  seductionAudioUrl: ANGEL_SEDUCTION_AUDIO_SRC,
  seductionAudioDuration: 229.2,
  seductionAudioVariants: {},
  seductionAudioDurations: {},
  seductionTriggerMode: 'balanced',
  thankJanAudioUrl: '/voices/female/thank_jan.mp3',
  thankJanAudioDuration: 8.9,
  udoBarkAudioUrl: ANGEL_UDO_BARK_AUDIO_SRC,
  musicTracks: DEFAULT_MUSIC_TRACKS.map((t) => ({ ...t })),
};

const VIDEO_ROTATION_STORAGE_KEY = 'chess_angel_video_rotation_v2';

const listeners = new Set<() => void>();
let initialFetchStarted = false;
let idleRotationCursor = 0;
let idleCursorHydrated = false;
let lastPickedIdleUrl = '';
let lastSecondaryIdleAtMs = 0;
const secondaryIdleLastPlayedAt = new Map<string, number>();

const escapeRotationCursor: Record<AngelEscapeCueKey, number> = {
  point_you: 0,
  point_me: 0,
  push_button: 0,
};
const escapeCursorHydrated: Partial<Record<AngelEscapeCueKey, boolean>> = {};
const lastPickedEscapeUrl: Partial<Record<AngelEscapeCueKey, string>> = {};
const primedEscapePreviewUrl: Partial<Record<AngelEscapeCueKey, string>> = {};

const caseRotationCursor: Partial<Record<CommentaryCaseId, number>> = {};
const lastPickedCaseUrl: Partial<Record<CommentaryCaseId, string>> = {};
const lastCaseTriggerKey: Partial<Record<CommentaryCaseId, string>> = {};
const primedCasePreviewUrl: Partial<Record<CommentaryCaseId, string>> = {};
const lastGroupTriggerKey: Partial<Record<AngelExpressionGroup, string>> = {};

// Hydrate rotation cursors across sessions (via localStorage with sessionStorage fallback for
// Safari Private Mode, Firefox ETP, and Android/iOS in-app WebViews) so every alternative video
// (#2..#N, idle_1..8, escape #2..6) plays with equal opportunity on every OS and device.
function hydrateRotationCursors(): void {
  if (typeof window === 'undefined') return;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(VIDEO_ROTATION_STORAGE_KEY);
  } catch {
    // ignore localStorage restrictions
  }
  if (!raw) {
    try {
      raw = window.sessionStorage.getItem(VIDEO_ROTATION_STORAGE_KEY);
    } catch {
      // ignore sessionStorage restrictions
    }
  }
  if (!raw) return;

  try {
    const parsed = JSON.parse(raw) as {
      idle?: unknown;
      escapes?: Record<string, unknown>;
      cases?: Record<string, unknown>;
    };
    if (typeof parsed.idle === 'number' && Number.isFinite(parsed.idle) && parsed.idle >= 0) {
      idleRotationCursor = Math.floor(parsed.idle);
      idleCursorHydrated = true;
    }
    if (parsed.escapes && typeof parsed.escapes === 'object') {
      for (const k of ALL_ESCAPE_CUE_KEYS) {
        const v = parsed.escapes[k];
        if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          escapeRotationCursor[k] = Math.floor(v);
          escapeCursorHydrated[k] = true;
        }
      }
    }
    if (parsed.cases && typeof parsed.cases === 'object') {
      for (const [k, v] of Object.entries(parsed.cases)) {
        if (k in CASE_TO_GROUP && typeof v === 'number' && Number.isFinite(v) && v >= 0) {
          caseRotationCursor[k as CommentaryCaseId] = Math.floor(v);
        }
      }
    }
  } catch {
    // ignore malformed storage JSON
  }
}

function persistRotationCursors(): void {
  if (typeof window === 'undefined') return;
  const serialized = JSON.stringify({
    idle: idleRotationCursor,
    escapes: escapeRotationCursor,
    cases: caseRotationCursor,
  });
  try {
    window.localStorage.setItem(VIDEO_ROTATION_STORAGE_KEY, serialized);
  } catch {
    // ignore localStorage restrictions
  }
  try {
    window.sessionStorage.setItem(VIDEO_ROTATION_STORAGE_KEY, serialized);
  } catch {
    // ignore sessionStorage restrictions
  }
}

hydrateRotationCursors();

// Per-game play counters for non-case video slots (secondary idles, escape slots, #1/#2 fork sub-slots)
const gameSlotPlayCounts = new Map<string, number>();

const SECONDARY_IDLE_GLOBAL_COOLDOWN_MS = 0;
const SECONDARY_IDLE_PER_CLIP_COOLDOWN_MS = 0;

function filterLockedRecordToExistingOnDisk<T extends Record<string, string | undefined>>(
  record: T,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(record)) {
    if (typeof v !== 'string' || v.length === 0) continue;
    const clean = stripAssetQuery(v);
    if (STUDIO_EXISTING_VIDEO_URLS.size === 0 || STUDIO_EXISTING_VIDEO_URLS.has(clean)) {
      out[k] = v;
    }
  }
  return out;
}

function collectRuntimeMapMediaUrls(map: AngelVideoMapPayload): string[] {
  const urls: string[] = [];
  const push = (u?: string | null) => {
    if (u && typeof u === 'string') urls.push(u);
  };
  push(map.idle);
  push(map.defaultSpeaking);
  push(map.mouseIdle);
  push(map.mouseIdleWake);
  push(map.dogRunVideo);
  push(map.danceStarsVideo);
  push(map.seductionAudioUrl);
  push(map.thankJanAudioUrl);
  push(map.udoBarkAudioUrl);
  for (const dict of [map.idleVariants, map.groups, map.cases, map.escapes, map.seductionAudioVariants]) {
    if (!dict) continue;
    for (const v of Object.values(dict)) push(v);
  }
  for (const t of map.musicTracks || []) {
    push(t?.url);
  }
  return urls;
}

function notifyListeners(): void {
  syncStudioRuntimeUrlsForPreload(
    collectRuntimeMapMediaUrls(runtimeOverrides),
    runtimeOverrides.videoSizes,
  );
  for (const fn of listeners) {
    fn();
  }
}

const sessionReplacedSlots = new Set<string>();
let dogRunJumpMutationSeq = 0;
let dogRunJumpDebounceTimer: number | null = null;
let pendingDogRunJumpSec: number | null = null;
let dogRunExitPxMutationSeq = 0;
let dogRunExitPxDebounceTimer: number | null = null;
let pendingDogRunExitYPx: number | null = null;
let pendingDogRunExitXPx: number | null = null;
let openingFlowchartMutationSeq = 0;
let openingFlowchartDebounceTimer: number | null = null;
let pendingOpeningFlowchartStartSec: number | null = null;
let pendingOpeningFlowchartDensity: number | null = null;
let calcPureTreeMutationSeq = 0;
let calcPureTreeDebounceTimer: number | null = null;
let pendingCalcPureTreeOffsetX: number | null = null;
let pendingCalcPureTreeOffsetY: number | null = null;
let pendingCalcPureTreeDensity: number | null = null;
let angelBgTransparencyMutationSeq = 0;
let angelBgTransparencyDebounceTimer: number | null = null;
let pendingAngelBgTransparency: number | null = null;

function stampMediaRecord<T extends Record<string, string | undefined>>(
  record?: T,
): Record<string, string> {
  const out: Record<string, string> = {};
  if (!record) return out;
  for (const [k, v] of Object.entries(record)) {
    if (typeof v === 'string' && v.length > 0) {
      out[k] = withAssetBuildVersion(v);
    }
  }
  return out;
}

function normalizeMapPayload(data?: Partial<AngelVideoMapPayload>): AngelVideoMapPayload {
  const variants: Record<string, string> = stampMediaRecord(ANGEL_LOCKED_IDLE_VARIANTS);
  if (data?.idle && !data.idle.toLowerCase().includes('builtin_idle_8.mp4')) {
    variants.idle_1 = withAssetBuildVersion(data.idle);
  }
  if (data?.idleVariants && typeof data.idleVariants === 'object') {
    for (const [k, v] of Object.entries(data.idleVariants)) {
      if (typeof v === 'string' && v.length > 0) {
        const normKey = k === 'idle_listening' ? 'idle_1' : k;
        if (normKey === 'idle_8' || v.toLowerCase().includes('builtin_idle_8.mp4')) {
          continue;
        }
        variants[normKey] = withAssetBuildVersion(v);
      }
    }
  }
  const fallbackLipSync = runtimeOverrides.lipSync || readStoredLipSyncFallback();
  const rawLip = data?.lipSync;
  const lipSync: AngelLipSyncConfig = rawLip
    ? {
        defaultEnabled: rawLip.defaultEnabled !== false,
        groups: { ...(rawLip.groups || {}) },
        cases: { ...(rawLip.cases || {}) },
      }
    : fallbackLipSync;
  saveStoredLipSyncFallback(lipSync);

  const prevEscEnabled = runtimeOverrides.escapeEnabled || {
    point_you: true,
    point_me: true,
    push_button: true,
  };
  const escapeEnabled: Partial<Record<AngelEscapeCueKey, boolean>> = {
    point_you:
      typeof data?.escapeEnabled?.point_you === 'boolean'
        ? data.escapeEnabled.point_you
        : prevEscEnabled.point_you !== false,
    point_me:
      typeof data?.escapeEnabled?.point_me === 'boolean'
        ? data.escapeEnabled.point_me
        : prevEscEnabled.point_me !== false,
    push_button:
      typeof data?.escapeEnabled?.push_button === 'boolean'
        ? data.escapeEnabled.push_button
        : prevEscEnabled.push_button !== false,
  };

  const fallbackCaseCues = runtimeOverrides.caseEscapeCues || readStoredCaseCuesFallback();
  const caseEscapeCues: AngelCaseEscapeCuesMap = {};
  const sourceCaseCues =
    data?.caseEscapeCues && typeof data.caseEscapeCues === 'object'
      ? data.caseEscapeCues
      : fallbackCaseCues;
  for (const [cId, cueObj] of Object.entries(sourceCaseCues)) {
    if (cueObj && typeof cueObj === 'object') {
      const cleaned: Partial<Record<AngelEscapeCueKey, CaseEscapeCueRule>> = {};
      if (cueObj.point_you === 'on' || cueObj.point_you === 'off') {
        cleaned.point_you = cueObj.point_you;
      }
      if (cueObj.point_me === 'on' || cueObj.point_me === 'off') {
        cleaned.point_me = cueObj.point_me;
      }
      if (cueObj.push_button === 'on' || cueObj.push_button === 'off') {
        cleaned.push_button = cueObj.push_button;
      }
      if (Object.keys(cleaned).length > 0) {
        caseEscapeCues[cId as CommentaryCaseId] = cleaned;
      }
    }
  }
  saveStoredCaseCuesFallback(caseEscapeCues);

  const fallbackMaxPlays = runtimeOverrides.videoMaxPlays || readStoredVideoMaxPlaysFallback();
  const videoMaxPlays: Record<string, number> = { ...DEFAULT_VIDEO_MAX_PLAYS };
  const sourceMaxPlays =
    data?.videoMaxPlays && typeof data.videoMaxPlays === 'object'
      ? data.videoMaxPlays
      : fallbackMaxPlays;
  for (const [slotId, val] of Object.entries(sourceMaxPlays)) {
    if (typeof val === 'number' && Number.isFinite(val) && (val === -1 || val >= 0)) {
      videoMaxPlays[slotId] = Math.floor(val);
    }
  }
  saveStoredVideoMaxPlaysFallback(videoMaxPlays);

  const fallbackPlayToEnd = runtimeOverrides.videoPlayToEnd || readStoredVideoPlayToEndFallback();
  const videoPlayToEnd: Record<string, boolean> = { ...DEFAULT_VIDEO_PLAY_TO_END };
  const sourcePlayToEnd =
    data?.videoPlayToEnd && typeof data.videoPlayToEnd === 'object'
      ? data.videoPlayToEnd
      : fallbackPlayToEnd;
  for (const [slotId, val] of Object.entries(sourcePlayToEnd)) {
    if (typeof val === 'boolean') {
      videoPlayToEnd[slotId] = val;
    }
  }
  saveStoredVideoPlayToEndFallback(videoPlayToEnd);

  // Keep seduction Escape Cues & Lip-Sync Tail OFF by default unless explicitly configured
  if (!caseEscapeCues.seduction) {
    caseEscapeCues.seduction = { point_you: 'off', point_me: 'off', push_button: 'off' };
  }
  if (!lipSync.cases.seduction) {
    lipSync.cases.seduction = 'off';
  }
  if (!caseEscapeCues.thank_jan) {
    caseEscapeCues.thank_jan = { point_you: 'off', point_me: 'off', push_button: 'off' };
  }
  if (!lipSync.cases.thank_jan) {
    lipSync.cases.thank_jan = 'off';
  }

  const rawSeductionAudioUrl =
    typeof data?.seductionAudioUrl === 'string' &&
    data.seductionAudioUrl.length > 0 &&
    !data.seductionAudioUrl.includes('Chess_Angle__a_beautiful_queen_and_her_infinite_re_8a3d493b')
      ? data.seductionAudioUrl
      : runtimeOverrides.seductionAudioUrl || ANGEL_SEDUCTION_AUDIO_SRC;
  const seductionAudioUrl = withAssetBuildVersion(rawSeductionAudioUrl);
  const seductionAudioDuration =
    typeof data?.seductionAudioDuration === 'number' &&
    Number.isFinite(data.seductionAudioDuration) &&
    data.seductionAudioDuration > 0
      ? data.seductionAudioDuration
      : runtimeOverrides.seductionAudioDuration ?? 4.5;

  const thankJanAudioUrl = withAssetBuildVersion(
    typeof data?.thankJanAudioUrl === 'string' && data.thankJanAudioUrl.length > 0
      ? data.thankJanAudioUrl
      : runtimeOverrides.thankJanAudioUrl || '/voices/female/thank_jan.mp3',
  );
  const thankJanAudioDuration =
    typeof data?.thankJanAudioDuration === 'number' &&
    Number.isFinite(data.thankJanAudioDuration) &&
    data.thankJanAudioDuration > 0
      ? data.thankJanAudioDuration
      : runtimeOverrides.thankJanAudioDuration ?? 7.5;

  const seductionAudioVariants: Record<string, string> = stampMediaRecord({
    ...(runtimeOverrides.seductionAudioVariants || {}),
    ...(data?.seductionAudioVariants || {}),
  });
  const seductionAudioDurations: Record<string, number> = {
    ...(runtimeOverrides.seductionAudioDurations || {}),
    ...(data?.seductionAudioDurations || {}),
  };
  const validModes: ReadonlySet<string> = new Set(['balanced', 'frequent', 'dominant', 'tactical']);
  const seductionTriggerMode: SeductionTriggerMode =
    typeof data?.seductionTriggerMode === 'string' && validModes.has(data.seductionTriggerMode)
      ? (data.seductionTriggerMode as SeductionTriggerMode)
      : runtimeOverrides.seductionTriggerMode || 'balanced';

  VOICE_CLIP_DURATION_SEC.seduction_v1 = seductionAudioDuration;
  VOICE_CLIP_DURATION_SEC.seduction_v2 = seductionAudioDuration;
  VOICE_CLIP_DURATION_SEC.seduction_v3 = seductionAudioDuration;
  setSeductionAudioUrlOverride(seductionAudioUrl);

  VOICE_CLIP_DURATION_SEC.thank_jan_v1 = thankJanAudioDuration;
  if (stripAssetQuery(thankJanAudioUrl) !== '/voices/female/thank_jan.mp3') {
    VOICE_CLIP_DURATION_SEC.thank_jan_v2 = thankJanAudioDuration;
    VOICE_CLIP_DURATION_SEC.thank_jan_v3 = thankJanAudioDuration;
    VOICE_CLIP_DURATION_SEC.thank_jan_v4 = thankJanAudioDuration;
    VOICE_CLIP_DURATION_SEC.thank_jan_v5 = thankJanAudioDuration;
  }
  setThankJanAudioUrlOverride(thankJanAudioUrl);

  const udoBarkAudioUrl =
    typeof data?.udoBarkAudioUrl === 'string' && data.udoBarkAudioUrl.trim().length > 0
      ? withAssetBuildVersion(data.udoBarkAudioUrl.trim())
      : runtimeOverrides.udoBarkAudioUrl && runtimeOverrides.udoBarkAudioUrl.trim().length > 0
        ? withAssetBuildVersion(runtimeOverrides.udoBarkAudioUrl.trim())
        : withAssetBuildVersion(ANGEL_UDO_BARK_AUDIO_SRC);
  soundEngine.setUdoBarkAudioUrl(udoBarkAudioUrl);

  const rawMusicTracks: MusicTrack[] = Array.isArray(data?.musicTracks)
    ? data.musicTracks
        .filter(
          (t): t is MusicTrack =>
            Boolean(
              t &&
                typeof t.id === 'string' &&
                typeof t.title === 'string' &&
                typeof t.url === 'string' &&
                t.url.startsWith('/assets/aistudio/'),
            ),
        )
        .map((t) => ({ ...t, url: withAssetBuildVersion(t.url) }))
    : (runtimeOverrides.musicTracks || []).map((t) => ({ ...t, url: withAssetBuildVersion(t.url) }));
  // Always keep all locked soundtrack slots present while allowing updated URLs (e.g. Chess_Angel_Theme.mp3) to replace a slot in place
  const mergedMusicTracks: MusicTrack[] = DEFAULT_MUSIC_TRACKS.map((t) => ({
    ...t,
    url: withAssetBuildVersion(t.url),
  }));
  for (const track of rawMusicTracks) {
    const cleanUrl = stripAssetQuery(track.url);
    if (
      cleanUrl === '/assets/aistudio/Chess_Angle_RAP.mp3' ||
      cleanUrl === '/assets/aistudio/Angle_45923f8a.mp3'
    ) {
      continue;
    }
    const slotIdx = mergedMusicTracks.findIndex(
      (m) =>
        m.id === track.id ||
        m.title.toLowerCase() === track.title.toLowerCase() ||
        stripAssetQuery(m.url) === cleanUrl,
    );
    if (slotIdx >= 0) {
      mergedMusicTracks[slotIdx] = {
        ...mergedMusicTracks[slotIdx],
        url: track.url,
      };
    } else {
      mergedMusicTracks.push(track);
    }
  }
  const musicTracks: MusicTrack[] = mergedMusicTracks;
  setMusicTracksOverride(musicTracks);

  const validPresets: ReadonlySet<string> = new Set([
    'lossless_21',
    'balanced_24',
    'mobile_27',
    'mute_only',
  ]);
  const compressionPreset: AngelCompressionPreset =
    typeof data?.compressionPreset === 'string' && validPresets.has(data.compressionPreset)
      ? (data.compressionPreset as AngelCompressionPreset)
      : runtimeOverrides.compressionPreset || 'lossless_21';

  return {
    idle: variants.idle_1 || (data?.idle ? withAssetBuildVersion(data.idle) : undefined),
    idleVariants: variants,
    defaultSpeaking: withAssetBuildVersion(
      data?.defaultSpeaking || ANGEL_DEFAULT_SPEAKING_VIDEO_SRC,
    ),
    mouseIdle: withAssetBuildVersion(
      typeof data?.mouseIdle === 'string' && data.mouseIdle.length > 0
        ? data.mouseIdle
        : ANGEL_MOUSE_IDLE_SLEEP_VIDEO_SRC,
    ),
    mouseIdleWake: withAssetBuildVersion(
      typeof data?.mouseIdleWake === 'string' && data.mouseIdleWake.length > 0
        ? data.mouseIdleWake
        : ANGEL_MOUSE_IDLE_WAKE_VIDEO_SRC,
    ),
    groups: stampMediaRecord(data?.groups),
    cases: stampMediaRecord({
      ...filterLockedRecordToExistingOnDisk(ANGEL_LOCKED_CASES),
      ...(data?.cases || {}),
    }),
    escapes: stampMediaRecord({
      ...filterLockedRecordToExistingOnDisk(ANGEL_LOCKED_ESCAPES),
      ...(data?.escapes || {}),
    }),
    escapeEnabled,
    caseEscapeCues,
    videoMaxPlays,
    videoPlayToEnd,
    lipSync,
    videoDurations: data?.videoDurations || runtimeOverrides.videoDurations || {},
    videoSizes: data?.videoSizes || runtimeOverrides.videoSizes || {},
    videoOptimized: data?.videoOptimized || runtimeOverrides.videoOptimized || {},
    compressionPreset,
    escapeApexes: data?.escapeApexes || runtimeOverrides.escapeApexes || {},
    seductionAudioUrl,
    seductionAudioDuration,
    seductionAudioVariants,
    seductionAudioDurations,
    seductionTriggerMode,
    thankJanAudioUrl,
    thankJanAudioDuration,
    udoBarkAudioUrl,
    dogRunVideo: withAssetBuildVersion(
      typeof data?.dogRunVideo === 'string' && data.dogRunVideo.length > 0
        ? data.dogRunVideo
        : ANGEL_DOG_RUN_VIDEO_SRC,
    ),
    dogRunJumpSec:
      pendingDogRunJumpSec !== null
        ? pendingDogRunJumpSec
        : typeof data?.dogRunJumpSec === 'number' &&
            Number.isFinite(data.dogRunJumpSec) &&
            data.dogRunJumpSec >= 0 &&
            data.dogRunJumpSec <= 30
          ? Math.round(data.dogRunJumpSec * 10) / 10
          : runtimeOverrides.dogRunJumpSec ?? 6.2,
    dogRunExitYPx:
      pendingDogRunExitYPx !== null
        ? pendingDogRunExitYPx
        : typeof data?.dogRunExitYPx === 'number' &&
            Number.isFinite(data.dogRunExitYPx) &&
            data.dogRunExitYPx >= 0 &&
            data.dogRunExitYPx <= ANGEL_VIDEO_NATIVE_H
          ? Math.round(data.dogRunExitYPx)
          : runtimeOverrides.dogRunExitYPx ?? DEFAULT_DOG_RUN_EXIT_Y_PX,
    dogRunExitXPx:
      pendingDogRunExitXPx !== null
        ? pendingDogRunExitXPx
        : typeof data?.dogRunExitXPx === 'number' &&
            Number.isFinite(data.dogRunExitXPx) &&
            data.dogRunExitXPx >= -80 &&
            data.dogRunExitXPx <= ANGEL_VIDEO_NATIVE_W
          ? Math.round(data.dogRunExitXPx)
          : runtimeOverrides.dogRunExitXPx ?? DEFAULT_DOG_RUN_EXIT_X_PX,
    openingFlowchartStartSec:
      pendingOpeningFlowchartStartSec !== null
        ? pendingOpeningFlowchartStartSec
        : typeof data?.openingFlowchartStartSec === 'number' &&
            Number.isFinite(data.openingFlowchartStartSec) &&
            data.openingFlowchartStartSec >= 0 &&
            data.openingFlowchartStartSec <= 15
          ? Math.round(data.openingFlowchartStartSec * 100) / 100
          : runtimeOverrides.openingFlowchartStartSec ?? DEFAULT_OPENING_FLOWCHART_START_SEC,
    openingFlowchartDensity:
      pendingOpeningFlowchartDensity !== null
        ? pendingOpeningFlowchartDensity
        : typeof data?.openingFlowchartDensity === 'number' &&
            Number.isFinite(data.openingFlowchartDensity) &&
            data.openingFlowchartDensity >= 0.25 &&
            data.openingFlowchartDensity <= 2.5
          ? Math.round(data.openingFlowchartDensity * 100) / 100
          : runtimeOverrides.openingFlowchartDensity ?? DEFAULT_OPENING_FLOWCHART_DENSITY,
    calcPureTreeOffsetX:
      pendingCalcPureTreeOffsetX !== null
        ? pendingCalcPureTreeOffsetX
        : typeof data?.calcPureTreeOffsetX === 'number' &&
            Number.isFinite(data.calcPureTreeOffsetX) &&
            data.calcPureTreeOffsetX >= -240 &&
            data.calcPureTreeOffsetX <= 240
          ? Math.round(data.calcPureTreeOffsetX)
          : runtimeOverrides.calcPureTreeOffsetX ?? DEFAULT_CALC_PURE_TREE_OFFSET_X,
    calcPureTreeOffsetY:
      pendingCalcPureTreeOffsetY !== null
        ? pendingCalcPureTreeOffsetY
        : typeof data?.calcPureTreeOffsetY === 'number' &&
            Number.isFinite(data.calcPureTreeOffsetY) &&
            data.calcPureTreeOffsetY >= -240 &&
            data.calcPureTreeOffsetY <= 240
          ? Math.round(data.calcPureTreeOffsetY)
          : runtimeOverrides.calcPureTreeOffsetY ?? DEFAULT_CALC_PURE_TREE_OFFSET_Y,
    calcPureTreeDensity:
      pendingCalcPureTreeDensity !== null
        ? pendingCalcPureTreeDensity
        : typeof data?.calcPureTreeDensity === 'number' &&
            Number.isFinite(data.calcPureTreeDensity) &&
            data.calcPureTreeDensity >= 0.25 &&
            data.calcPureTreeDensity <= 2.5
          ? Math.round(data.calcPureTreeDensity * 100) / 100
          : runtimeOverrides.calcPureTreeDensity ?? DEFAULT_CALC_PURE_TREE_DENSITY,
    angelBgTransparency:
      pendingAngelBgTransparency !== null
        ? pendingAngelBgTransparency
        : typeof data?.angelBgTransparency === 'number' &&
            Number.isFinite(data.angelBgTransparency) &&
            data.angelBgTransparency >= 0 &&
            data.angelBgTransparency <= 1
          ? Math.round(data.angelBgTransparency * 100) / 100
          : runtimeOverrides.angelBgTransparency ?? DEFAULT_ANGEL_BG_TRANSPARENCY,
    danceStarsVideo: withAssetBuildVersion(
      typeof data?.danceStarsVideo === 'string' && data.danceStarsVideo.length > 0
        ? data.danceStarsVideo
        : ANGEL_DANCE_STARS_VIDEO_SRC,
    ),
    musicTracks,
  };
}

// Immediately hydrate runtimeOverrides from the bundled angel_video_map.json at module load
// so 100% of videos, durations, sizes, and studio rules are active at t=0ms in published builds.
runtimeOverrides = normalizeMapPayload(bundledAngelVideoMapJson as Partial<AngelVideoMapPayload>);
syncStudioRuntimeUrlsForPreload(
  collectRuntimeMapMediaUrls(runtimeOverrides),
  runtimeOverrides.videoSizes,
);

/**
 * Returns the configured maximum plays per chess game for `slotId` (e.g. `'case:tree_browse'`,
 * `'escape:point_you'`, `'idle:idle_2'`), or `null` when set to Unlimited (`∞`).
 * Defaults `'case:tree_browse'` and `'case:hesitate_hint'` to `6` so their 6-step sequential
 * shorter alternatives play once each and then stop repeating for the rest of the match.
 */
export function getVideoSlotMaxPlays(
  slotId: string,
  map: AngelVideoMapPayload = runtimeOverrides,
): number | null {
  const raw = map.videoMaxPlays?.[slotId] ?? DEFAULT_VIDEO_MAX_PLAYS[slotId];
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    return null;
  }
  return Math.floor(raw);
}

export function canPlayVideoSlotInGame(
  slotId: string,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  const max = getVideoSlotMaxPlays(slotId, map);
  if (max === null) return true;
  if (max <= 0) return false;
  const used = gameSlotPlayCounts.get(slotId) || 0;
  return used < max;
}

export function recordVideoSlotPlayInGame(slotId: string): void {
  gameSlotPlayCounts.set(slotId, (gameSlotPlayCounts.get(slotId) || 0) + 1);
}

export function resetGameVideoPlayCounts(): void {
  gameSlotPlayCounts.clear();
  lastCaseTriggerKey.hesitate_hint = undefined;
  lastCaseTriggerKey.warn_fork_2step = undefined;
  lastCaseTriggerKey.warn_double = undefined;
  lastCaseTriggerKey.undo_done = undefined;
  lastCaseTriggerKey.ask_promotion = undefined;
  lastCaseTriggerKey.capture_minor = undefined;
  lastCaseTriggerKey.checkmate_win = undefined;
  lastCaseTriggerKey.checkmate_lose = undefined;
  for (const g of Object.keys(lastGroupTriggerKey) as AngelExpressionGroup[]) {
    delete lastGroupTriggerKey[g];
  }
}

/**
 * Full reset of all Chess Angel video play counts, idle/case/escape rotation cursors,
 * cooldown maps, and trigger keys so every video and variant starts fresh from #1.
 */
export function resetAllAngelVideoState(): void {
  gameSlotPlayCounts.clear();
  idleRotationCursor = 0;
  secondaryIdleLastPlayedAt.clear();
  escapeRotationCursor.point_you = 0;
  escapeRotationCursor.point_me = 0;
  escapeRotationCursor.push_button = 0;
  for (const k of Object.keys(caseRotationCursor) as CommentaryCaseId[]) {
    delete caseRotationCursor[k];
  }
  for (const k of Object.keys(lastCaseTriggerKey) as CommentaryCaseId[]) {
    delete lastCaseTriggerKey[k];
  }
  for (const g of Object.keys(lastGroupTriggerKey) as AngelExpressionGroup[]) {
    delete lastGroupTriggerKey[g];
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(VIDEO_ROTATION_STORAGE_KEY);
    } catch {
      // ignore
    }
  }
  setNextSeductionPlaybackAudio(null);
}

/**
 * Resolves the video URL currently assigned to a Video Studio `slotId`
 * (`idle:*`, `default:speaking_default`, `group:*`, `case:*`, `escape:*`).
 */
export function getVideoUrlForSlotId(
  slotId: string,
  map: AngelVideoMapPayload = runtimeOverrides,
): string | undefined {
  if (slotId === 'default:speaking_default') {
    return map.defaultSpeaking || ANGEL_DEFAULT_SPEAKING_VIDEO_SRC;
  }
  const colonIdx = slotId.indexOf(':');
  if (colonIdx <= 0) return undefined;
  const kind = slotId.slice(0, colonIdx);
  const key = slotId.slice(colonIdx + 1);

  if (kind === 'idle') {
    if (key === 'idle_1' || key === 'idle_listening') {
      return map.idleVariants?.idle_1 || map.idle || ANGEL_IDLE_LISTENING_VIDEO_SRC;
    }
    return map.idleVariants?.[key];
  }
  if (kind === 'group') {
    return (
      map.groups?.[key as AngelExpressionGroup] ||
      ANGEL_GROUP_VIDEO_MAP[key as AngelExpressionGroup]
    );
  }
  if (kind === 'case') {
    return (
      map.cases?.[key as AnyCaseSlotKey] ||
      ANGEL_CASE_VIDEO_MAP[key as CommentaryCaseId]
    );
  }
  if (kind === 'escape') {
    return map.escapes?.[key as AngelEscapeSlotKey];
  }
  if (kind === 'special' && key === 'dog_run') {
    return map.dogRunVideo;
  }
  if (kind === 'special' && key === 'dance_stars') {
    return map.danceStarsVideo;
  }
  return undefined;
}

/**
 * Returns true if `slotId` (`idle:*`, `default:speaking_default`, `case:*`, `escape:*`) is
 * permanently locked into the app bundle and has not been replaced with an unsaved override
 * in the current Studio session.
 */
export function isSlotLockedInApp(
  slotId: string,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  if (sessionReplacedSlots.has(slotId)) return false;
  const activeClean = getVideoUrlForSlotId(slotId, map)?.split('?')[0];
  if (!activeClean) return false;
  if (slotId === 'default:speaking_default') {
    return activeClean === ANGEL_DEFAULT_SPEAKING_VIDEO_SRC;
  }
  const colonIdx = slotId.indexOf(':');
  if (colonIdx <= 0) return false;
  const kind = slotId.slice(0, colonIdx);
  const key = slotId.slice(colonIdx + 1);
  if (kind === 'idle') {
    if (key === 'idle_1' || key === 'idle_listening') {
      return activeClean === ANGEL_IDLE_LISTENING_VIDEO_SRC;
    }
    return activeClean === ANGEL_LOCKED_IDLE_VARIANTS[key];
  }
  if (kind === 'case') {
    return activeClean === ANGEL_LOCKED_CASES[key as AnyCaseSlotKey];
  }
  if (kind === 'escape') {
    return activeClean === ANGEL_LOCKED_ESCAPES[key as AngelEscapeSlotKey];
  }
  if (kind === 'special' && key === 'dog_run') {
    return activeClean === ANGEL_DOG_RUN_VIDEO_SRC;
  }
  if (kind === 'special' && key === 'dance_stars') {
    return activeClean === ANGEL_DANCE_STARS_VIDEO_SRC;
  }
  return false;
}

/**
 * Finds all Video Studio `slotId`s (`case:*`, `idle:*`, `group:*`, `escape:*`, `default:*`)
 * that own `url`.
 */
export function findSlotIdsForVideoUrl(
  url: string | undefined | null,
  map: AngelVideoMapPayload = runtimeOverrides,
): string[] {
  if (!url) return [];
  const clean = url.split('?')[0];
  const found: string[] = [];
  const add = (id: string) => {
    if (!found.includes(id)) found.push(id);
  };

  const m = /\/angel_(idle|special|default|group|case|escape)_([a-z0-9_]+)\.mp4$/i.exec(clean);
  if (m) {
    const kind = m[1].toLowerCase();
    const rawKey = m[2].toLowerCase();
    const key = kind === 'idle' && rawKey === 'idle_listening' ? 'idle_1' : rawKey;
    add(`${kind}:${key}`);
  }
  const mBuiltin = /\/builtin_([a-z0-9_]+)\.mp4$/i.exec(clean);
  if (mBuiltin) {
    const bKey = mBuiltin[1].toLowerCase();
    if (bKey === 'default_speaking') {
      add('default:speaking_default');
    } else if (bKey === 'dog_run') {
      add('special:dog_run');
    } else if (bKey === 'dance_stars') {
      add('special:dance_stars');
    } else if (bKey.startsWith('idle_')) {
      add(`idle:${bKey}`);
    } else if (bKey.startsWith('escape_')) {
      add(`escape:${bKey.slice('escape_'.length)}`);
    } else if (bKey !== 'mouse_idle_sleep' && bKey !== 'mouse_wake_up') {
      add(`case:${bKey}`);
    }
  }

  const idle1 = (
    map.idleVariants?.idle_1 ||
    map.idle ||
    ANGEL_IDLE_LISTENING_VIDEO_SRC
  ).split('?')[0];
  if (clean === idle1) add('idle:idle_1');

  if (map.dogRunVideo && map.dogRunVideo.split('?')[0] === clean) {
    add('special:dog_run');
  }
  if (map.danceStarsVideo && map.danceStarsVideo.split('?')[0] === clean) {
    add('special:dance_stars');
  }

  for (const [k, v] of Object.entries(map.idleVariants || {})) {
    if (v && v.split('?')[0] === clean) add(`idle:${k}`);
  }

  const defSpeak = (map.defaultSpeaking || ANGEL_DEFAULT_SPEAKING_VIDEO_SRC).split('?')[0];
  if (clean === defSpeak) add('default:speaking_default');

  for (const [k, v] of Object.entries(map.groups || {})) {
    if (v && v.split('?')[0] === clean) add(`group:${k}`);
  }
  for (const [k, v] of Object.entries(ANGEL_GROUP_VIDEO_MAP)) {
    if (v && v.split('?')[0] === clean) add(`group:${k}`);
  }

  for (const [k, v] of Object.entries(map.cases || {})) {
    if (v && v.split('?')[0] === clean) add(`case:${k}`);
  }
  for (const [k, v] of Object.entries(ANGEL_CASE_VIDEO_MAP)) {
    if (v && v.split('?')[0] === clean) add(`case:${k}`);
  }

  for (const [k, v] of Object.entries(map.escapes || {})) {
    if (v && v.split('?')[0] === clean) add(`escape:${k}`);
  }

  return found;
}

/**
 * Returns true when `slotId` is automatically protected from being cut short because its
 * attached video exceeds `LONG_VIDEO_AUTO_NO_CUT_MIN_SEC` (`5.2s`) and the developer has
 * not explicitly overridden `videoPlayToEnd[slotId]`.
 */
export function isVideoSlotAutoProtectedByLength(
  slotId: string,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  if (typeof map.videoPlayToEnd?.[slotId] === 'boolean') return false;
  if (slotId === 'default:speaking_default') return false;
  if (/^case:seduction(_\d+)?$/i.test(slotId)) return false;
  if (DEFAULT_VIDEO_PLAY_TO_END[slotId]) return false;
  const slotUrl = getVideoUrlForSlotId(slotId, map);
  const dur = getVideoFileDurationSec(slotUrl, map);
  return dur !== null && dur > LONG_VIDEO_AUTO_NO_CUT_MIN_SEC;
}

/**
 * Returns true if `slotId` (e.g. `'case:lost_queen'`, `'escape:point_you'`, `'idle:idle_8'`)
 * is protected as un-cuttable (`No Cut - Play to End`).
 * - Honors explicit developer consent (`videoPlayToEnd[slotId] === false` allows cuts; `true` locks).
 * - Automatically protects all longer videos (`> 5.2s`) unless unlocked by the developer.
 */
export function isVideoSlotPlayToEnd(
  slotId: string,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  const explicit = map.videoPlayToEnd?.[slotId];
  if (typeof explicit === 'boolean') return explicit;
  if (slotId === 'default:speaking_default') return false;
  if (/^case:seduction(_\d+)?$/i.test(slotId)) return true;
  if (DEFAULT_VIDEO_PLAY_TO_END[slotId]) return true;

  const slotUrl = getVideoUrlForSlotId(slotId, map);
  const dur = getVideoFileDurationSec(slotUrl, map);
  if (dur !== null && dur > LONG_VIDEO_AUTO_NO_CUT_MIN_SEC) {
    return true;
  }
  return false;
}

/**
 * Returns true if the given video URL must play to its very end without pre-end morph cuts,
 * escape start-seeks, or mid-clip interruptions.
 * Longer videos (`> 5.2s`) are protected automatically unless the developer explicitly set
 * `videoPlayToEnd[slotId] = false` on that slot in Chess Angel Video Studio.
 */
export function isVideoUrlPlayToEnd(
  url: string | undefined | null,
  map: AngelVideoMapPayload = runtimeOverrides,
  liveDurationSec?: number,
): boolean {
  if (!url) return false;
  const clean = url.split('?')[0];
  const slotIds = findSlotIdsForVideoUrl(clean, map);

  if (slotIds.some((id) => map.videoPlayToEnd?.[id] === true)) {
    return true;
  }
  if (slotIds.length > 0 && slotIds.every((id) => map.videoPlayToEnd?.[id] === false)) {
    return false;
  }
  if (slotIds.some((id) => isVideoSlotPlayToEnd(id, map))) {
    return true;
  }

  const defSpeak = (map.defaultSpeaking || ANGEL_DEFAULT_SPEAKING_VIDEO_SRC).split('?')[0];
  if (clean === defSpeak) {
    return false;
  }

  const dur =
    getVideoFileDurationSec(clean, map) ??
    (typeof liveDurationSec === 'number' && Number.isFinite(liveDurationSec) && liveDurationSec > 0
      ? liveDurationSec
      : null);
  return dur !== null && dur > LONG_VIDEO_AUTO_NO_CUT_MIN_SEC;
}

/**
 * Returns true if a Video Studio commentary case (or its active sub-slots, parent group, or
 * default speaking fallback) has `No Cut - Play to End` enabled.
 */
export function isEffectiveCasePlayToEnd(
  caseId: CommentaryCaseId,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  if (map.videoPlayToEnd?.[`case:${caseId}`] === false) return false;
  if (isVideoSlotPlayToEnd(`case:${caseId}`, map)) return true;

  if (caseId === 'seduction') {
    for (const entry of getSeductionCaseEntries(map)) {
      if (isVideoSlotPlayToEnd(`case:${entry.key}`, map)) return true;
    }
    return true;
  }

  const caseEntries = getCaseSlotEntries(caseId, map);
  for (const entry of caseEntries) {
    if (isVideoSlotPlayToEnd(`case:${entry.key}`, map)) return true;
  }

  const hasCustomOrBuiltInCase =
    caseEntries.length > 0 || Boolean(ANGEL_CASE_VIDEO_MAP[caseId]);
  const group = CASE_TO_GROUP[caseId];
  if (!hasCustomOrBuiltInCase && group) {
    if (isVideoSlotPlayToEnd(`group:${group}`, map)) return true;
    const hasGroupVideo = Boolean(map.groups?.[group] || ANGEL_GROUP_VIDEO_MAP[group]);
    if (!hasGroupVideo && isVideoSlotPlayToEnd('default:speaking_default', map)) {
      return true;
    }
  } else if (group && isVideoSlotPlayToEnd(`group:${group}`, map)) {
    const explicitCase = map.videoPlayToEnd?.[`case:${caseId}`];
    if (explicitCase !== false) return true;
  }

  return false;
}

/**
 * Returns true if the currently playing utterance + video URL must play to its very end
 * unless the developer explicitly consented (`videoPlayToEnd[slotId] = false`) to allow cuts.
 */
export function isUtterancePlayToEnd(
  activeUrl: string | undefined | null,
  clipId?: VoiceClipId | null,
  map: AngelVideoMapPayload = runtimeOverrides,
  liveDurationSec?: number,
): boolean {
  const slotIds = findSlotIdsForVideoUrl(activeUrl, map);
  if (slotIds.length > 0 && slotIds.every((id) => map.videoPlayToEnd?.[id] === false)) {
    return false;
  }
  if (isVideoUrlPlayToEnd(activeUrl, map, liveDurationSec)) return true;
  const caseId = extractCaseIdFromClip(clipId);
  if (caseId) {
    if (map.videoPlayToEnd?.[`case:${caseId}`] === false) return false;
    if (isEffectiveCasePlayToEnd(caseId, map)) return true;
  }
  return false;
}

// Connect opponentVoice commentary case quotas directly to Video Studio's `case:<caseId>` maxPlays!
registerCaseMaxPlaysProvider((caseId) => getVideoSlotMaxPlays(`case:${caseId}`));

export function getVideoFileDurationSec(
  url: string | undefined,
  map: AngelVideoMapPayload = runtimeOverrides,
): number | null {
  if (!url) return null;
  const clean = url.split('?')[0];
  const d = map.videoDurations?.[clean];
  return typeof d === 'number' && Number.isFinite(d) ? d : null;
}

export function getVideoFileSizeBytes(
  url: string | undefined,
  map: AngelVideoMapPayload = runtimeOverrides,
): number | null {
  if (!url) return null;
  const clean = url.split('?')[0];
  const sz = map.videoSizes?.[clean];
  return typeof sz === 'number' && Number.isFinite(sz) && sz > 0 ? sz : null;
}

export function getVideoOptimizedInfo(
  url: string | undefined,
  map: AngelVideoMapPayload = runtimeOverrides,
): AngelVideoOptimizedInfo | null {
  if (!url) return null;
  const clean = url.split('?')[0];
  const info = map.videoOptimized?.[clean];
  return info && typeof info === 'object' ? info : null;
}

/**
 * Returns the exact gesture pointing apex timestamp (in seconds) inside an Escape Overlay .mp4
 * so we can pre-roll and start-seek the video to hit its finger point on the exact spoken word!
 */
export function getEscapeVideoApexSec(
  url: string | undefined,
  cueKey: AngelEscapeCueKey,
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (url) {
    const clean = url.split('?')[0];
    const measured = map.escapeApexes?.[clean];
    if (typeof measured === 'number' && Number.isFinite(measured) && measured > 0.1) {
      return measured;
    }
    if (clean.endsWith('point_you_2.mp4')) return 1.45;
    if (clean.endsWith('push_button_2.mp4')) return 1.65;
  }
  if (cueKey === 'point_you') return 2.3;
  if (cueKey === 'point_me') return 1.5;
  return 1.3;
}

export function getAngelVideoOverridesSnapshot(): AngelVideoMapPayload {
  return runtimeOverrides;
}

export async function refreshAngelVideoOverrides(): Promise<AngelVideoMapPayload> {
  // In production consumer builds, bundledAngelVideoMapJson is statically locked at build time;
  // skipping network fetch prevents a stale Service Worker cache from downgrading videos or music tracks.
  if (!import.meta.env.DEV) {
    return runtimeOverrides;
  }
  const endpoints = ['/api/angel-videos', '/assets/aistudio/angel_video_map.json'];
  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        cache: 'no-store',
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('json')) {
        const data = (await res.json()) as Partial<AngelVideoMapPayload>;
        runtimeOverrides = normalizeMapPayload(data);
        notifyListeners();
        return runtimeOverrides;
      }
    } catch {
      // Try next bundled endpoint or fall back to compiled defaults cleanly
    }
  }
  return runtimeOverrides;
}

export function subscribeAngelVideoOverrides(listener: () => void): () => void {
  listeners.add(listener);
  if (!initialFetchStarted && typeof window !== 'undefined') {
    initialFetchStarted = true;
    void refreshAngelVideoOverrides();
  }
  return () => {
    listeners.delete(listener);
  };
}

export interface UploadAngelVideoResult {
  url: string;
  extractedAudio: boolean;
  inBytes?: number;
  outBytes?: number;
  compressed?: boolean;
  crf?: number;
}

export interface CompressAngelVideosResult {
  crf: number;
  totalFiles: number;
  compressedCount: number;
  skippedCount: number;
  beforeBytes: number;
  afterBytes: number;
}

export async function uploadAngelPortraitVideo(
  kind: 'idle' | 'special' | 'default' | 'group' | 'case' | 'escape',
  key: string,
  file: File,
): Promise<UploadAngelVideoResult> {
  const res = await fetch(`/api/angel-videos/${encodeURIComponent(kind)}/${encodeURIComponent(key)}`, {
    method: 'POST',
    headers: buildStudioAuthHeaders({
      'Content-Type': file.type || 'video/mp4',
    }),
    body: file,
  });
  handleUnauthorizedStudioResponse(res);
  if (!res.ok) {
    throw new Error('Failed to upload video');
  }
  const payload = (await res.json()) as {
    ok: boolean;
    url: string;
    extractedAudio?: boolean;
    inBytes?: number;
    outBytes?: number;
    compressed?: boolean;
    crf?: number;
    map: Partial<AngelVideoMapPayload>;
  };
  sessionReplacedSlots.add(`${kind}:${key}`);
  runtimeOverrides = normalizeMapPayload(payload.map);
  notifyListeners();
  return {
    url: payload.url,
    extractedAudio: Boolean(payload.extractedAudio),
    inBytes: payload.inBytes,
    outBytes: payload.outBytes,
    compressed: payload.compressed,
    crf: payload.crf,
  };
}

export async function updateAngelCompressionPreset(
  preset: AngelCompressionPreset,
): Promise<void> {
  runtimeOverrides = { ...runtimeOverrides, compressionPreset: preset };
  notifyListeners();

  try {
    const res = await fetch('/api/angel-videos/compression-preset', {
      method: 'PUT',
      headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ preset }),
    });
    handleUnauthorizedStudioResponse(res);
    if (res.ok) {
      const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
      runtimeOverrides = normalizeMapPayload(payload.map);
      notifyListeners();
    }
  } catch {
    // Keep optimistic state if offline
  }
}

export async function compressAngelStudioVideos(options?: {
  preset?: Exclude<AngelCompressionPreset, 'mute_only'>;
  targetUrl?: string;
  force?: boolean;
}): Promise<CompressAngelVideosResult> {
  const res = await fetch('/api/angel-videos/compress', {
    method: 'POST',
    headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(options || {}),
  });
  handleUnauthorizedStudioResponse(res);
  if (!res.ok) {
    throw new Error('Failed to compress portrait videos');
  }
  const payload = (await res.json()) as {
    ok: boolean;
    crf: number;
    totalFiles: number;
    compressedCount: number;
    skippedCount: number;
    beforeBytes: number;
    afterBytes: number;
    map: Partial<AngelVideoMapPayload>;
  };
  runtimeOverrides = normalizeMapPayload(payload.map);
  notifyListeners();
  return {
    crf: payload.crf,
    totalFiles: payload.totalFiles,
    compressedCount: payload.compressedCount,
    skippedCount: payload.skippedCount,
    beforeBytes: payload.beforeBytes,
    afterBytes: payload.afterBytes,
  };
}

export async function uploadAngelSeductionAudio(
  file: File,
): Promise<{ audioUrl: string; audioDuration: number }> {
  const res = await fetch('/api/angel-videos/seduction-audio', {
    method: 'POST',
    headers: buildStudioAuthHeaders({
      'Content-Type': file.type || 'audio/mpeg',
    }),
    body: file,
  });
  handleUnauthorizedStudioResponse(res);
  if (!res.ok) {
    throw new Error('Failed to upload seduction.mp3');
  }
  const payload = (await res.json()) as {
    ok: boolean;
    audioUrl: string;
    audioDuration: number;
    map: Partial<AngelVideoMapPayload>;
  };
  runtimeOverrides = normalizeMapPayload(payload.map);
  notifyListeners();
  return { audioUrl: payload.audioUrl, audioDuration: payload.audioDuration };
}

export async function uploadUdoBarkAudio(file: File): Promise<{ audioUrl: string }> {
  const res = await fetch('/api/angel-videos/udo-bark-audio', {
    method: 'POST',
    headers: buildStudioAuthHeaders({
      'Content-Type': file.type || 'audio/mpeg',
    }),
    body: file,
  });
  handleUnauthorizedStudioResponse(res);
  if (!res.ok) {
    throw new Error('Failed to upload Udo barking audio');
  }
  const payload = (await res.json()) as {
    ok: boolean;
    audioUrl: string;
    map: Partial<AngelVideoMapPayload>;
  };
  runtimeOverrides = normalizeMapPayload({
    ...payload.map,
    udoBarkAudioUrl: payload.audioUrl,
  });
  notifyListeners();
  return { audioUrl: payload.audioUrl };
}

export async function resetUdoBarkAudio(): Promise<void> {
  const res = await fetch('/api/angel-videos/udo-bark-audio', {
    method: 'DELETE',
    headers: buildStudioAuthHeaders(),
  });
  handleUnauthorizedStudioResponse(res);
  if (!res.ok) {
    throw new Error('Failed to clear Udo barking audio');
  }
  const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
  runtimeOverrides = normalizeMapPayload({
    ...payload.map,
    udoBarkAudioUrl: ANGEL_UDO_BARK_AUDIO_SRC,
  });
  notifyListeners();
}

export async function resetAngelPortraitVideo(
  kind: 'idle' | 'special' | 'default' | 'group' | 'case' | 'escape',
  key: string,
): Promise<void> {
  const res = await fetch(`/api/angel-videos/${encodeURIComponent(kind)}/${encodeURIComponent(key)}`, {
    method: 'DELETE',
    headers: buildStudioAuthHeaders(),
  });
  handleUnauthorizedStudioResponse(res);
  if (!res.ok) {
    throw new Error('Failed to reset video slot');
  }
  sessionReplacedSlots.delete(`${kind}:${key}`);
  const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
  runtimeOverrides = normalizeMapPayload(payload.map);
  notifyListeners();
}

function saveStoredDogRunJumpSecFallback(sec: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOG_RUN_JUMP_SEC_STORAGE_KEY, String(sec));
  } catch {
    // ignore storage errors
  }
}

export async function updateAngelDogRunJumpSec(
  jumpSec: number,
  options?: { immediate?: boolean },
): Promise<void> {
  const clamped = Math.max(0, Math.min(30, Math.round(jumpSec * 10) / 10));
  const seq = ++dogRunJumpMutationSeq;
  pendingDogRunJumpSec = clamped;
  saveStoredDogRunJumpSecFallback(clamped);
  runtimeOverrides = { ...runtimeOverrides, dogRunJumpSec: clamped };
  notifyListeners();

  const sendSave = async () => {
    try {
      const res = await fetch('/api/angel-videos/dog-run-jump', {
        method: 'PUT',
        headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ jumpSec: clamped }),
      });
      handleUnauthorizedStudioResponse(res);
      if (seq !== dogRunJumpMutationSeq) {
        return;
      }
      if (res.ok) {
        const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
        pendingDogRunJumpSec = null;
        runtimeOverrides = normalizeMapPayload(payload.map);
        runtimeOverrides = { ...runtimeOverrides, dogRunJumpSec: clamped };
        notifyListeners();
      } else {
        pendingDogRunJumpSec = null;
      }
    } catch {
      if (seq === dogRunJumpMutationSeq) {
        pendingDogRunJumpSec = null;
      }
    }
  };

  if (typeof window !== 'undefined' && dogRunJumpDebounceTimer !== null) {
    window.clearTimeout(dogRunJumpDebounceTimer);
    dogRunJumpDebounceTimer = null;
  }

  if (options?.immediate || typeof window === 'undefined') {
    await sendSave();
    return;
  }

  dogRunJumpDebounceTimer = window.setTimeout(() => {
    dogRunJumpDebounceTimer = null;
    if (seq === dogRunJumpMutationSeq) {
      void sendSave();
    }
  }, 140);
}

export function getAngelDogRunVideoUrl(
  map: AngelVideoMapPayload = runtimeOverrides,
): string | undefined {
  return withAssetBuildVersion(map.dogRunVideo || ANGEL_DOG_RUN_VIDEO_SRC);
}

export function getAngelDogRunJumpSec(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingDogRunJumpSec !== null) return pendingDogRunJumpSec;
  const raw = map.dogRunJumpSec;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 30 ? raw : 6.2;
}

function saveStoredDogRunExitPxFallback(xPx: number, yPx: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(DOG_RUN_EXIT_PX_STORAGE_KEY, JSON.stringify({ xPx, yPx }));
  } catch {
    // ignore storage errors
  }
}

export function getAngelDogRunExitYPx(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingDogRunExitYPx !== null) return pendingDogRunExitYPx;
  const raw = map.dogRunExitYPx;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= ANGEL_VIDEO_NATIVE_H
    ? Math.round(raw)
    : DEFAULT_DOG_RUN_EXIT_Y_PX;
}

export function getAngelDogRunExitXPx(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingDogRunExitXPx !== null) return pendingDogRunExitXPx;
  const raw = map.dogRunExitXPx;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= -80 && raw <= ANGEL_VIDEO_NATIVE_W
    ? Math.round(raw)
    : DEFAULT_DOG_RUN_EXIT_X_PX;
}

export async function updateAngelDogRunExitPx(
  coords: { xPx?: number; yPx?: number },
  options?: { immediate?: boolean },
): Promise<void> {
  const nextY =
    coords.yPx !== undefined && Number.isFinite(coords.yPx)
      ? Math.max(0, Math.min(ANGEL_VIDEO_NATIVE_H, Math.round(coords.yPx)))
      : getAngelDogRunExitYPx();
  const nextX =
    coords.xPx !== undefined && Number.isFinite(coords.xPx)
      ? Math.max(-80, Math.min(ANGEL_VIDEO_NATIVE_W, Math.round(coords.xPx)))
      : getAngelDogRunExitXPx();

  const seq = ++dogRunExitPxMutationSeq;
  pendingDogRunExitYPx = nextY;
  pendingDogRunExitXPx = nextX;
  saveStoredDogRunExitPxFallback(nextX, nextY);
  runtimeOverrides = { ...runtimeOverrides, dogRunExitYPx: nextY, dogRunExitXPx: nextX };
  notifyListeners();

  const sendSave = async () => {
    try {
      const res = await fetch('/api/angel-videos/dog-run-jump', {
        method: 'PUT',
        headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ exitYPx: nextY, exitXPx: nextX }),
      });
      handleUnauthorizedStudioResponse(res);
      if (seq !== dogRunExitPxMutationSeq) return;
      if (res.ok) {
        const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
        pendingDogRunExitYPx = null;
        pendingDogRunExitXPx = null;
        runtimeOverrides = normalizeMapPayload(payload.map);
        runtimeOverrides = { ...runtimeOverrides, dogRunExitYPx: nextY, dogRunExitXPx: nextX };
        notifyListeners();
      } else {
        pendingDogRunExitYPx = null;
        pendingDogRunExitXPx = null;
      }
    } catch {
      if (seq === dogRunExitPxMutationSeq) {
        pendingDogRunExitYPx = null;
        pendingDogRunExitXPx = null;
      }
    }
  };

  if (typeof window !== 'undefined' && dogRunExitPxDebounceTimer !== null) {
    window.clearTimeout(dogRunExitPxDebounceTimer);
    dogRunExitPxDebounceTimer = null;
  }

  if (options?.immediate || typeof window === 'undefined') {
    await sendSave();
    return;
  }

  dogRunExitPxDebounceTimer = window.setTimeout(() => {
    dogRunExitPxDebounceTimer = null;
    if (seq === dogRunExitPxMutationSeq) {
      void sendSave();
    }
  }, 120);
}

export function getAngelDanceStarsVideoUrl(
  map: AngelVideoMapPayload = runtimeOverrides,
): string | undefined {
  return withAssetBuildVersion(map.danceStarsVideo || ANGEL_DANCE_STARS_VIDEO_SRC);
}

const OPENING_FLOWCHART_CONFIG_STORAGE_KEY = 'chessangel_opening_flowchart_cfg_v1';

function saveStoredOpeningFlowchartFallback(startSec: number, density: number): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      OPENING_FLOWCHART_CONFIG_STORAGE_KEY,
      JSON.stringify({ startSec, density }),
    );
  } catch {
    // ignore storage errors
  }
}

export function getOpeningFlowchartStartSec(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingOpeningFlowchartStartSec !== null) return pendingOpeningFlowchartStartSec;
  const raw = map.openingFlowchartStartSec;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 15
    ? Math.round(raw * 100) / 100
    : DEFAULT_OPENING_FLOWCHART_START_SEC;
}

export function getOpeningFlowchartDensity(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingOpeningFlowchartDensity !== null) return pendingOpeningFlowchartDensity;
  const raw = map.openingFlowchartDensity;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0.25 && raw <= 2.5
    ? Math.round(raw * 100) / 100
    : DEFAULT_OPENING_FLOWCHART_DENSITY;
}

export async function updateOpeningFlowchartConfig(
  cfg: { startSec?: number; density?: number },
  options?: { immediate?: boolean },
): Promise<void> {
  const nextStart =
    cfg.startSec !== undefined && Number.isFinite(cfg.startSec)
      ? Math.max(0, Math.min(15, Math.round(cfg.startSec * 100) / 100))
      : getOpeningFlowchartStartSec();
  const nextDensity =
    cfg.density !== undefined && Number.isFinite(cfg.density)
      ? Math.max(0.25, Math.min(2.5, Math.round(cfg.density * 100) / 100))
      : getOpeningFlowchartDensity();

  const seq = ++openingFlowchartMutationSeq;
  pendingOpeningFlowchartStartSec = nextStart;
  pendingOpeningFlowchartDensity = nextDensity;
  saveStoredOpeningFlowchartFallback(nextStart, nextDensity);
  runtimeOverrides = {
    ...runtimeOverrides,
    openingFlowchartStartSec: nextStart,
    openingFlowchartDensity: nextDensity,
  };
  notifyListeners();

  const sendSave = async () => {
    try {
      const res = await fetch('/api/angel-videos/opening-flowchart', {
        method: 'PUT',
        headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ startSec: nextStart, density: nextDensity }),
      });
      handleUnauthorizedStudioResponse(res);
      if (seq !== openingFlowchartMutationSeq) return;
      if (res.ok) {
        const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
        pendingOpeningFlowchartStartSec = null;
        pendingOpeningFlowchartDensity = null;
        runtimeOverrides = normalizeMapPayload(payload.map);
        runtimeOverrides = {
          ...runtimeOverrides,
          openingFlowchartStartSec: nextStart,
          openingFlowchartDensity: nextDensity,
        };
        notifyListeners();
      } else {
        pendingOpeningFlowchartStartSec = null;
        pendingOpeningFlowchartDensity = null;
      }
    } catch {
      if (seq === openingFlowchartMutationSeq) {
        pendingOpeningFlowchartStartSec = null;
        pendingOpeningFlowchartDensity = null;
      }
    }
  };

  if (typeof window !== 'undefined' && openingFlowchartDebounceTimer !== null) {
    window.clearTimeout(openingFlowchartDebounceTimer);
    openingFlowchartDebounceTimer = null;
  }

  if (options?.immediate || typeof window === 'undefined') {
    await sendSave();
    return;
  }

  openingFlowchartDebounceTimer = window.setTimeout(() => {
    openingFlowchartDebounceTimer = null;
    if (seq === openingFlowchartMutationSeq) {
      void sendSave();
    }
  }, 140);
}

const CALC_PURE_TREE_CONFIG_STORAGE_KEY = 'chessangel_calc_pure_tree_cfg_v1';

function saveStoredCalcPureTreeFallback(
  offsetX: number,
  offsetY: number,
  density: number,
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      CALC_PURE_TREE_CONFIG_STORAGE_KEY,
      JSON.stringify({ offsetX, offsetY, density }),
    );
  } catch {
    // ignore storage errors
  }
}

export function getCalcPureTreeOffsetX(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingCalcPureTreeOffsetX !== null) return pendingCalcPureTreeOffsetX;
  const raw = map.calcPureTreeOffsetX;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= -240 && raw <= 240
    ? Math.round(raw)
    : DEFAULT_CALC_PURE_TREE_OFFSET_X;
}

export function getCalcPureTreeOffsetY(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingCalcPureTreeOffsetY !== null) return pendingCalcPureTreeOffsetY;
  const raw = map.calcPureTreeOffsetY;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= -240 && raw <= 240
    ? Math.round(raw)
    : DEFAULT_CALC_PURE_TREE_OFFSET_Y;
}

export function getCalcPureTreeDensity(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingCalcPureTreeDensity !== null) return pendingCalcPureTreeDensity;
  const raw = map.calcPureTreeDensity;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0.25 && raw <= 2.5
    ? Math.round(raw * 100) / 100
    : DEFAULT_CALC_PURE_TREE_DENSITY;
}

export async function updateCalcPureTreeConfig(
  cfg: { offsetX?: number; offsetY?: number; density?: number },
  options?: { immediate?: boolean },
): Promise<void> {
  const nextX =
    cfg.offsetX !== undefined && Number.isFinite(cfg.offsetX)
      ? Math.max(-240, Math.min(240, Math.round(cfg.offsetX)))
      : getCalcPureTreeOffsetX();
  const nextY =
    cfg.offsetY !== undefined && Number.isFinite(cfg.offsetY)
      ? Math.max(-240, Math.min(240, Math.round(cfg.offsetY)))
      : getCalcPureTreeOffsetY();
  const nextDensity =
    cfg.density !== undefined && Number.isFinite(cfg.density)
      ? Math.max(0.25, Math.min(2.5, Math.round(cfg.density * 100) / 100))
      : getCalcPureTreeDensity();

  const seq = ++calcPureTreeMutationSeq;
  pendingCalcPureTreeOffsetX = nextX;
  pendingCalcPureTreeOffsetY = nextY;
  pendingCalcPureTreeDensity = nextDensity;
  saveStoredCalcPureTreeFallback(nextX, nextY, nextDensity);
  runtimeOverrides = {
    ...runtimeOverrides,
    calcPureTreeOffsetX: nextX,
    calcPureTreeOffsetY: nextY,
    calcPureTreeDensity: nextDensity,
  };
  notifyListeners();

  const sendSave = async () => {
    try {
      const res = await fetch('/api/angel-videos/calc-pure-tree', {
        method: 'PUT',
        headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ offsetX: nextX, offsetY: nextY, density: nextDensity }),
      });
      handleUnauthorizedStudioResponse(res);
      if (seq !== calcPureTreeMutationSeq) return;
      if (res.ok) {
        const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
        pendingCalcPureTreeOffsetX = null;
        pendingCalcPureTreeOffsetY = null;
        pendingCalcPureTreeDensity = null;
        runtimeOverrides = normalizeMapPayload(payload.map);
        runtimeOverrides = {
          ...runtimeOverrides,
          calcPureTreeOffsetX: nextX,
          calcPureTreeOffsetY: nextY,
          calcPureTreeDensity: nextDensity,
        };
        notifyListeners();
      } else {
        pendingCalcPureTreeOffsetX = null;
        pendingCalcPureTreeOffsetY = null;
        pendingCalcPureTreeDensity = null;
      }
    } catch {
      if (seq === calcPureTreeMutationSeq) {
        pendingCalcPureTreeOffsetX = null;
        pendingCalcPureTreeOffsetY = null;
        pendingCalcPureTreeDensity = null;
      }
    }
  };

  if (typeof window !== 'undefined' && calcPureTreeDebounceTimer !== null) {
    window.clearTimeout(calcPureTreeDebounceTimer);
    calcPureTreeDebounceTimer = null;
  }

  if (options?.immediate || typeof window === 'undefined') {
    await sendSave();
    return;
  }

  calcPureTreeDebounceTimer = window.setTimeout(() => {
    calcPureTreeDebounceTimer = null;
    if (seq === calcPureTreeMutationSeq) {
      void sendSave();
    }
  }, 140);
}

export function getAngelBgTransparency(
  map: AngelVideoMapPayload = runtimeOverrides,
): number {
  if (pendingAngelBgTransparency !== null) return pendingAngelBgTransparency;
  const raw = map.angelBgTransparency;
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 && raw <= 1
    ? Math.round(raw * 100) / 100
    : DEFAULT_ANGEL_BG_TRANSPARENCY;
}

export async function updateAngelBgTransparency(
  transparency: number,
  options?: { immediate?: boolean },
): Promise<void> {
  const clamped = Number.isFinite(transparency)
    ? Math.max(0, Math.min(1, Math.round(transparency * 100) / 100))
    : DEFAULT_ANGEL_BG_TRANSPARENCY;

  const seq = ++angelBgTransparencyMutationSeq;
  pendingAngelBgTransparency = clamped;
  runtimeOverrides = {
    ...runtimeOverrides,
    angelBgTransparency: clamped,
  };
  notifyListeners();

  const sendSave = async () => {
    try {
      const res = await fetch('/api/angel-videos/bg-transparency', {
        method: 'PUT',
        headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ transparency: clamped }),
      });
      handleUnauthorizedStudioResponse(res);
      if (seq !== angelBgTransparencyMutationSeq) return;
      if (res.ok) {
        const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
        pendingAngelBgTransparency = null;
        runtimeOverrides = normalizeMapPayload(payload.map);
        runtimeOverrides = {
          ...runtimeOverrides,
          angelBgTransparency: clamped,
        };
        notifyListeners();
      } else {
        pendingAngelBgTransparency = null;
      }
    } catch {
      if (seq === angelBgTransparencyMutationSeq) {
        pendingAngelBgTransparency = null;
      }
    }
  };

  if (typeof window !== 'undefined' && angelBgTransparencyDebounceTimer !== null) {
    window.clearTimeout(angelBgTransparencyDebounceTimer);
    angelBgTransparencyDebounceTimer = null;
  }

  if (options?.immediate || typeof window === 'undefined') {
    await sendSave();
    return;
  }

  angelBgTransparencyDebounceTimer = window.setTimeout(() => {
    angelBgTransparencyDebounceTimer = null;
    if (seq === angelBgTransparencyMutationSeq) {
      void sendSave();
    }
  }, 120);
}

export async function updateAngelEscapeEnabled(
  key: AngelEscapeCueKey,
  enabled: boolean,
): Promise<void> {
  const nextEnabled: Partial<Record<AngelEscapeCueKey, boolean>> = {
    ...(runtimeOverrides.escapeEnabled || {
      point_you: true,
      point_me: true,
      push_button: true,
    }),
    [key]: enabled,
  };
  runtimeOverrides = { ...runtimeOverrides, escapeEnabled: nextEnabled };
  notifyListeners();

  const res = await fetch('/api/angel-videos/escape-toggle', {
    method: 'PUT',
    headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ key, enabled }),
  });
  handleUnauthorizedStudioResponse(res);
  if (res.ok) {
    const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
    runtimeOverrides = normalizeMapPayload(payload.map);
    notifyListeners();
  }
}

export async function updateAngelCaseEscapeCue(
  caseId: CommentaryCaseId,
  cueKey: AngelEscapeCueKey,
  rule: 'on' | 'off' | 'inherit',
): Promise<void> {
  const prevMap: AngelCaseEscapeCuesMap = { ...(runtimeOverrides.caseEscapeCues || {}) };
  const nextCaseEntry: Partial<Record<AngelEscapeCueKey, CaseEscapeCueRule>> = {
    ...(prevMap[caseId] || {}),
  };

  if (rule === 'inherit') {
    delete nextCaseEntry[cueKey];
  } else {
    nextCaseEntry[cueKey] = rule;
  }

  if (Object.keys(nextCaseEntry).length === 0) {
    delete prevMap[caseId];
  } else {
    prevMap[caseId] = nextCaseEntry;
  }

  runtimeOverrides = { ...runtimeOverrides, caseEscapeCues: prevMap };
  saveStoredCaseCuesFallback(prevMap);
  notifyListeners();

  try {
    const res = await fetch('/api/angel-videos/case-cue', {
      method: 'PUT',
      headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ caseId, cueKey, rule }),
    });
    handleUnauthorizedStudioResponse(res);
    if (res.ok) {
      const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
      runtimeOverrides = normalizeMapPayload(payload.map);
      notifyListeners();
    }
  } catch {
    // Keep optimistic localStorage state if offline
  }
}

export async function updateAngelVideoMaxPlays(
  slotId: string,
  maxPlays: number | null,
): Promise<void> {
  const wireValue = maxPlays === null ? -1 : Math.max(0, Math.min(999, Math.floor(maxPlays)));
  const nextMaxPlays: Record<string, number> = {
    ...DEFAULT_VIDEO_MAX_PLAYS,
    ...(runtimeOverrides.videoMaxPlays || {}),
  };

  if (wireValue === -1) {
    if (slotId in DEFAULT_VIDEO_MAX_PLAYS) {
      nextMaxPlays[slotId] = -1;
    } else {
      delete nextMaxPlays[slotId];
    }
  } else {
    nextMaxPlays[slotId] = wireValue;
  }

  runtimeOverrides = { ...runtimeOverrides, videoMaxPlays: nextMaxPlays };
  saveStoredVideoMaxPlaysFallback(nextMaxPlays);
  notifyListeners();

  try {
    const res = await fetch('/api/angel-videos/max-plays', {
      method: 'PUT',
      headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ slotId, maxPlays: wireValue }),
    });
    handleUnauthorizedStudioResponse(res);
    if (res.ok) {
      const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
      runtimeOverrides = normalizeMapPayload(payload.map);
      notifyListeners();
    }
  } catch {
    // Keep optimistic localStorage state if offline
  }
}

export async function updateAngelVideoPlayToEnd(
  slotId: string,
  playToEnd: boolean,
): Promise<void> {
  const nextPlayToEnd: Record<string, boolean> = {
    ...DEFAULT_VIDEO_PLAY_TO_END,
    ...(runtimeOverrides.videoPlayToEnd || {}),
    [slotId]: playToEnd,
  };

  runtimeOverrides = { ...runtimeOverrides, videoPlayToEnd: nextPlayToEnd };
  saveStoredVideoPlayToEndFallback(nextPlayToEnd);
  notifyListeners();

  try {
    const res = await fetch('/api/angel-videos/play-to-end', {
      method: 'PUT',
      headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ slotId, playToEnd }),
    });
    handleUnauthorizedStudioResponse(res);
    if (res.ok) {
      const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
      runtimeOverrides = normalizeMapPayload(payload.map);
      notifyListeners();
    }
  } catch {
    // Keep optimistic localStorage state if offline
  }
}

export async function updateAngelSeductionTriggerMode(mode: SeductionTriggerMode): Promise<void> {
  runtimeOverrides = { ...runtimeOverrides, seductionTriggerMode: mode };
  notifyListeners();

  try {
    const res = await fetch('/api/angel-videos/seduction-mode', {
      method: 'PUT',
      headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ mode }),
    });
    handleUnauthorizedStudioResponse(res);
    if (res.ok) {
      const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
      runtimeOverrides = normalizeMapPayload(payload.map);
      notifyListeners();
    }
  } catch {
    // Keep optimistic runtime state if offline
  }
}

export async function updateAngelLipSyncRule(
  scope: 'global' | 'group' | 'case',
  key: string,
  rule: 'on' | 'off' | 'inherit',
): Promise<void> {
  // Optimistic update so UI & portrait video respond instantaneously
  const prevLip: AngelLipSyncConfig = runtimeOverrides.lipSync || {
    defaultEnabled: true,
    groups: {},
    cases: {},
  };
  const nextLip: AngelLipSyncConfig = {
    defaultEnabled: prevLip.defaultEnabled,
    groups: { ...prevLip.groups },
    cases: { ...prevLip.cases },
  };
  if (scope === 'global') {
    nextLip.defaultEnabled = rule !== 'off';
  } else if (scope === 'group') {
    if (rule === 'inherit') {
      delete nextLip.groups[key as AngelExpressionGroup];
    } else {
      nextLip.groups[key as AngelExpressionGroup] = rule;
    }
  } else {
    if (rule === 'inherit') {
      delete nextLip.cases[key as CommentaryCaseId];
    } else {
      nextLip.cases[key as CommentaryCaseId] = rule;
    }
  }
  runtimeOverrides = { ...runtimeOverrides, lipSync: nextLip };
  saveStoredLipSyncFallback(nextLip);
  notifyListeners();

  const res = await fetch('/api/angel-videos/lip-sync', {
    method: 'PUT',
    headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ scope, key, rule }),
  });
  handleUnauthorizedStudioResponse(res);
  if (res.ok) {
    const payload = (await res.json()) as { ok: boolean; map: Partial<AngelVideoMapPayload> };
    runtimeOverrides = normalizeMapPayload(payload.map);
    notifyListeners();
  }
}

export function extractCaseIdFromClip(clipId?: VoiceClipId | null): CommentaryCaseId | null {
  if (!clipId) return null;
  if (clipId.startsWith('intro_')) return 'intro';
  const stripped = clipId.replace(/_v\d+$/, '') as CommentaryCaseId;
  return stripped in CASE_TO_GROUP ? stripped : null;
}

export function parseIdleSlotNumber(key: string): number {
  const m = /^idle_(\d+)$/.exec(key);
  return m ? parseInt(m[1], 10) : 999;
}

/**
 * Returns the ordered active pool of Idle / Quiet Listening video URLs (1, 2, 3, or more).
 * Slot `idle_1` uses its custom `.mp4` if attached or falls back to the built-in silent idle clip;
 * any attached `idle_2`, `idle_3`, `idle_4`... alternatives are included in ascending order.
 */
export function getAngelIdleVideoPool(map: AngelVideoMapPayload = runtimeOverrides): string[] {
  const variants = map.idleVariants || {};
  const pool: string[] = [];

  const rawFirst = variants.idle_1 || map.idle || ANGEL_IDLE_LISTENING_VIDEO_SRC;
  const first = rawFirst.toLowerCase().includes('builtin_idle_8.mp4')
    ? ANGEL_IDLE_LISTENING_VIDEO_SRC
    : rawFirst;
  pool.push(first);

  const extraKeys = Object.keys(variants)
    .filter(
      (k) =>
        k !== 'idle_1' &&
        k !== 'idle_8' &&
        Boolean(variants[k]) &&
        !variants[k]!.toLowerCase().includes('builtin_idle_8.mp4'),
    )
    .sort((a, b) => parseIdleSlotNumber(a) - parseIdleSlotNumber(b));

  for (const k of extraKeys) {
    const url = variants[k];
    if (url && !pool.includes(url)) {
      pool.push(url);
    }
  }

  return pool.length > 0 ? pool : [withAssetBuildVersion(ANGEL_IDLE_LISTENING_VIDEO_SRC)];
}

/**
 * Picks (or peeks without consuming cooldowns when `commit === false`) the next Idle / Quiet Listening
 * video from the active pool so ALL idle clips (`idle_2`..`idle_8` and `idle_1`) play naturally across
 * every OS and browser without preloading accidentally burning the rotation or cooldowns.
 */
export function pickNextAngelIdleVideo(avoidUrl?: string, commit = true): string {
  const pool = getAngelIdleVideoPool();
  const primary = pool[0];
  if (pool.length <= 1) {
    if (commit) lastPickedIdleUrl = primary;
    warmAngelVideoUrlInCache(primary);
    return primary;
  }

  if (!idleCursorHydrated) {
    idleRotationCursor = Math.floor(Math.random() * pool.length);
    idleCursorHydrated = true;
    persistRotationCursors();
  }

  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const avoidClean = avoidUrl ? stripAssetQuery(avoidUrl) : '';
  const primaryClean = stripAssetQuery(primary);

  const globalCooldownActive =
    lastSecondaryIdleAtMs > 0 && now - lastSecondaryIdleAtMs < SECONDARY_IDLE_GLOBAL_COOLDOWN_MS;

  if (globalCooldownActive && avoidClean !== primaryClean) {
    if (commit) lastPickedIdleUrl = primary;
    warmAngelVideoUrlInCache(primary);
    return primary;
  }

  // Rotate evenly across ALL active idle clips (`idle_1`..`idle_8`) that aren't on cooldown or capped
  const variants = runtimeOverrides.idleVariants || {};
  const urlToIdleSlotId = new Map<string, string>();
  urlToIdleSlotId.set(primaryClean, 'idle:primary');
  for (const [k, u] of Object.entries(variants)) {
    if (u) {
      urlToIdleSlotId.set(stripAssetQuery(u), k === 'idle_1' ? 'idle:primary' : `idle:${k}`);
    }
  }

  for (let offset = 0; offset < pool.length; offset++) {
    const idx = (idleRotationCursor + offset) % pool.length;
    const candidate = pool[idx];
    const candidateClean = stripAssetQuery(candidate);
    const idleSlotId = urlToIdleSlotId.get(candidateClean);
    if (idleSlotId && !canPlayVideoSlotInGame(idleSlotId)) {
      continue;
    }
    const lastClipAt = secondaryIdleLastPlayedAt.get(candidateClean) || 0;
    const clipReady =
      lastClipAt === 0 || now - lastClipAt >= SECONDARY_IDLE_PER_CLIP_COOLDOWN_MS;

    if (candidateClean !== avoidClean && clipReady) {
      const nextIdx = (idx + 1) % pool.length;
      if (commit) {
        idleRotationCursor = nextIdx;
        persistRotationCursors();
        lastPickedIdleUrl = candidate;
        if (candidateClean !== primaryClean) {
          lastSecondaryIdleAtMs = now;
        }
        secondaryIdleLastPlayedAt.set(candidateClean, now);
        if (idleSlotId) {
          recordVideoSlotPlayInGame(idleSlotId);
        }
      }
      warmAngelVideoUrlInCache(candidate);
      warmAngelVideoUrlInCache(pool[nextIdx]);
      return candidate;
    }
  }

  // Fallback: if all idle clips matched avoidClean or were on short cooldown, pick the next clip in sequence
  const fallbackIdx = idleRotationCursor % pool.length;
  const fallbackCandidate =
    stripAssetQuery(pool[fallbackIdx]) === avoidClean
      ? pool[(fallbackIdx + 1) % pool.length]
      : pool[fallbackIdx];
  if (commit) {
    lastPickedIdleUrl = fallbackCandidate;
    idleRotationCursor = (idleRotationCursor + 1) % pool.length;
    persistRotationCursors();
    if (stripAssetQuery(fallbackCandidate) !== primaryClean) {
      lastSecondaryIdleAtMs = now;
    }
    secondaryIdleLastPlayedAt.set(stripAssetQuery(fallbackCandidate), now);
  }
  warmAngelVideoUrlInCache(fallbackCandidate);
  return fallbackCandidate;
}

/**
 * Pure read-only preview of the next Idle video URL for standby preloading (never mutates cursors or cooldowns).
 */
export function peekNextAngelIdleVideo(avoidUrl?: string): string {
  return pickNextAngelIdleVideo(avoidUrl, false);
}

export function resolveAngelIdleVideo(): string {
  return getAngelIdleVideoPool()[0];
}

/**
 * Computes prosody-weighted spoken progress [0..1] for character `charIdx` in `text`,
 * accounting for natural speech pauses at ellipses, periods, and commas.
 */
function computeProsodyProgress(text: string, charIdx: number): number {
  if (!text || text.length <= 1) return 0;
  let totalWeight = 0;
  let weightBefore = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    let w = 1;
    if (ch === '.' || ch === '!' || ch === '?' || ch === '—') {
      w = 3.1;
    } else if (ch === ',') {
      w = 2.1;
    }
    if (i < charIdx) {
      weightBefore += w;
    }
    totalWeight += w;
  }

  return totalWeight > 0 ? Math.max(0, Math.min(1, weightBefore / totalWeight)) : 0;
}

const ESCAPE_IDEAL_PRE_ROLL_SEC = 0.72;

/**
 * Scans spoken text for Chess Angel's special word-triggered gesture cues (`"you"`, `"me"`, & `"button"`),
 * anchoring `spokenWordSec` to exact acoustic waveform measurements for all bundled voice recordings
 * (and focal-word prosody alignment for any custom text).
 */
export function detectEscapeCuesInText(
  text: string | undefined | null,
  totalTalkSec = 5.5,
  clipId?: VoiceClipId | null,
): DetectedTextEscapeCue[] {
  if (!text) return [];
  const leadingSilenceSec = 0.15;
  const effectiveSpan = Math.max(0.75, totalTalkSec - leadingSilenceSec - 0.35);
  const useAcousticTable = Boolean(clipId && text === CLIP_TEXT[clipId]);
  const acousticEntry = useAcousticTable && clipId ? ACOUSTIC_CLIP_CUE_WORDS[clipId] : undefined;
  const cues: DetectedTextEscapeCue[] = [];

  // 1. Word "you" (pointing finger right at the player)
  const youMatch = /\byou\b/i.exec(text);
  if (youMatch && typeof youMatch.index === 'number') {
    const ratio = computeProsodyProgress(text, youMatch.index);
    const spokenWordSec =
      typeof acousticEntry?.point_you === 'number'
        ? acousticEntry.point_you
        : Number((leadingSilenceSec + ratio * effectiveSpan).toFixed(2));
    cues.push({
      key: 'point_you',
      matchedPhrase: youMatch[0],
      focalWord: youMatch[0],
      charIndex: youMatch.index,
      progressRatio: ratio,
      spokenWordSec,
      estimatedTriggerSec: Number(
        Math.max(0.03, spokenWordSec - ESCAPE_IDEAL_PRE_ROLL_SEC).toFixed(2),
      ),
    });
  }

  // 2. Words "me" & "I" (gesturing toward herself on "me" or "I")
  const selfMatches = Array.from(text.matchAll(/\b(?:me|i)\b/gi));
  const meMatch =
    selfMatches.find((m) => typeof m.index === 'number' && m.index >= 6) || selfMatches[0];
  if (meMatch && typeof meMatch.index === 'number') {
    const ratio = computeProsodyProgress(text, meMatch.index);
    const spokenWordSec =
      typeof acousticEntry?.point_me === 'number'
        ? acousticEntry.point_me
        : Number((leadingSilenceSec + ratio * effectiveSpan).toFixed(2));
    cues.push({
      key: 'point_me',
      matchedPhrase: meMatch[0],
      focalWord: meMatch[0],
      charIndex: meMatch.index,
      progressRatio: ratio,
      spokenWordSec,
      estimatedTriggerSec: Number(
        Math.max(0.03, spokenWordSec - ESCAPE_IDEAL_PRE_ROLL_SEC).toFixed(2),
      ),
    });
  }

  // 3. "push a button" / "clicking on a button" / "touch show hint" / "touch hint" / button below
  const buttonRegex =
    /\b(?:clicking[\s"“”'‘’]+on[\s"“”'‘’]+(?:a|the)[\s"“”'‘’]+button|touch[\s"“”'‘’]+show[\s"“”'‘’]+hint|touch[\s"“”'‘’]+hint|(?:push|pushing|press|pressing|click|clicking|touch|touching|tap|tapping)[\s"“”'‘’]+(?:on[\s"“”'‘’]+)?(?:a[\s"“”'‘’]+|the[\s"“”'‘’]+)?(?:[a-z]+[\s"“”'‘’]+){0,2}button|push\s+a\s+button|push\s+the\s+button|(?:touch|touching|click|clicking|press|pressing|tap|tapping|push|pushing)[\s"“”'‘’]+(?:(?:show[\s"“”'‘’]+)?hint|undo)|show\s+hint|click\s+to\s+confirm|button)\b/i;
  const btnMatch = buttonRegex.exec(text);
  if (btnMatch && typeof btnMatch.index === 'number') {
    // Anchor prosody timing right on the spoken word "button" (or "Hint"/"Undo"/"confirm") inside the phrase!
    const subButton = /\bbutton\b/i.exec(btnMatch[0]);
    const subAction = /\b(?:show\s+hint|hint|undo|confirm)\b/i.exec(btnMatch[0]);
    const focalSub = subButton || subAction;
    const focalIndex =
      btnMatch.index + (focalSub && typeof focalSub.index === 'number' ? focalSub.index : 0);
    const focalWord = focalSub ? focalSub[0] : btnMatch[0];
    const ratio = computeProsodyProgress(text, focalIndex);
    const spokenWordSec =
      typeof acousticEntry?.push_button === 'number'
        ? acousticEntry.push_button
        : Number((leadingSilenceSec + ratio * effectiveSpan).toFixed(2));
    cues.push({
      key: 'push_button',
      matchedPhrase: btnMatch[0],
      focalWord,
      charIndex: focalIndex,
      progressRatio: ratio,
      spokenWordSec,
      estimatedTriggerSec: Number(
        Math.max(0.03, spokenWordSec - ESCAPE_IDEAL_PRE_ROLL_SEC).toFixed(2),
      ),
    });
  }

  cues.sort((a, b) => a.spokenWordSec - b.spokenWordSec);
  return cues;
}

export interface CaseNaturalCueSummary {
  hasAny: boolean;
  inV1: boolean;
  variantLabel: 'v1' | 'v2' | 'v3' | null;
  cue: DetectedTextEscapeCue | null;
}

/**
 * Inspects v1, v2, and v3 of `caseId` to determine whether `cueKey` (`"you"`, `"me"`, or `"button"`)
 * naturally occurs in that saying and at what exact acoustic second.
 */
export function getCaseNaturalCueSummary(
  caseId: CommentaryCaseId,
  cueKey: AngelEscapeCueKey,
): CaseNaturalCueSummary {
  const variants: Array<'v1' | 'v2' | 'v3'> = ['v1', 'v2', 'v3'];
  for (const v of variants) {
    const clipId = `${caseId}_${v}` as VoiceClipId;
    const txt = CLIP_TEXT[clipId];
    const dur = VOICE_CLIP_DURATION_SEC[clipId] ?? 5.5;
    const found = detectEscapeCuesInText(txt, dur, clipId).find((c) => c.key === cueKey);
    if (found) {
      return {
        hasAny: true,
        inV1: v === 'v1',
        variantLabel: v,
        cue: found,
      };
    }
  }
  return {
    hasAny: false,
    inV1: false,
    variantLabel: null,
    cue: null,
  };
}

/**
 * Returns the effective Selected / Unselected state and display timing for `cueKey` (`"you"`, `"me"`, or `"button"`)
 * on a specific video / saying (`caseId`) in the Video Studio modal.
 */
export function getCaseEscapeCueStatus(
  caseId: CommentaryCaseId,
  cueKey: AngelEscapeCueKey,
  map: AngelVideoMapPayload = runtimeOverrides,
): {
  selected: boolean;
  explicitRule?: CaseEscapeCueRule;
  natural: CaseNaturalCueSummary;
  spokenWordSec: number;
  wordLabel: string;
} {
  const explicitRule = map.caseEscapeCues?.[caseId]?.[cueKey];
  const natural = getCaseNaturalCueSummary(caseId, cueKey);
  const selected =
    explicitRule === 'on' ? true : explicitRule === 'off' ? false : natural.hasAny;

  const v1ClipId = `${caseId}_v1` as VoiceClipId;
  const v1Dur = VOICE_CLIP_DURATION_SEC[v1ClipId] ?? 5.5;
  const fallbackRatio =
    cueKey === 'point_you' ? 0.42 : cueKey === 'point_me' ? 0.52 : 0.66;
  const fallbackForcedSec = Number(
    Math.max(0.55, Math.min(v1Dur - 0.65, v1Dur * fallbackRatio)).toFixed(2),
  );

  const spokenWordSec = natural.cue ? natural.cue.spokenWordSec : fallbackForcedSec;
  const wordLabel =
    cueKey === 'point_you'
      ? '"you"'
      : cueKey === 'point_me'
        ? natural.cue
          ? `"${natural.cue.focalWord}"`
          : '"me" / "I"'
        : natural.cue
          ? `"${natural.cue.focalWord}"`
          : '"button"';

  return {
    selected,
    explicitRule,
    natural,
    spokenWordSec,
    wordLabel,
  };
}

export function isEscapeCueEnabled(
  key: AngelEscapeCueKey,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  return map.escapeEnabled?.[key] !== false;
}

/**
 * Returns all attached video slots (`#1, #2, #3, #4...`) configured for `cueKey` in ascending slot order.
 */
export function getEscapeCueEntries(
  cueKey: AngelEscapeCueKey,
  map: AngelVideoMapPayload = runtimeOverrides,
): Array<{ slotKey: AngelEscapeSlotKey; num: number; url: string }> {
  const found: Array<{ slotKey: AngelEscapeSlotKey; num: number; url: string }> = [];
  for (const [k, u] of Object.entries(map.escapes || {})) {
    if (!u) continue;
    const num = parseEscapeSlotNumber(cueKey, k);
    if (num >= 1) {
      found.push({ slotKey: k as AngelEscapeSlotKey, num, url: u });
    }
  }
  found.sort((a, b) => a.num - b.num);
  return found;
}

/**
 * Returns the active pool (`#1..#N`) configured for `cueKey` (`point_you`, `point_me`, or `push_button`).
 */
export function getEscapeVideoPool(
  cueKey: AngelEscapeCueKey,
  map: AngelVideoMapPayload = runtimeOverrides,
): string[] {
  const pool: string[] = [];
  for (const item of getEscapeCueEntries(cueKey, map)) {
    if (!pool.includes(item.url)) {
      pool.push(item.url);
    }
  }
  return pool;
}

/**
 * Primes a specific Escape Overlay video URL (`#1..#N`) so clicking `Test` or uploading
 * a specific alternative slot in Video Studio previews that exact slot immediately.
 */
export function primeNextEscapeSlotPreview(
  cueKey: AngelEscapeCueKey,
  preferredUrl?: string,
): void {
  if (preferredUrl) {
    primedEscapePreviewUrl[cueKey] = preferredUrl;
  } else {
    delete primedEscapePreviewUrl[cueKey];
  }
}

function pickEscapeVideoForCue(
  cueKey: AngelEscapeCueKey,
  map: AngelVideoMapPayload,
  advanceCursor: boolean,
  isStudioPreview = false,
): string | null {
  const entries: Array<{ slotId: string; url: string }> = [];
  for (const item of getEscapeCueEntries(cueKey, map)) {
    const cleanUrl = stripAssetQuery(item.url);
    if (!entries.some((e) => stripAssetQuery(e.url) === cleanUrl)) {
      entries.push({ slotId: `escape:${item.slotKey}`, url: item.url });
    }
  }
  if (entries.length === 0) return null;

  const primed = primedEscapePreviewUrl[cueKey];
  if (primed) {
    const primedClean = stripAssetQuery(primed);
    const primedIdx = entries.findIndex((e) => stripAssetQuery(e.url) === primedClean);
    if (primedIdx >= 0) {
      const matchedUrl = entries[primedIdx].url;
      if (advanceCursor) {
        delete primedEscapePreviewUrl[cueKey];
        escapeRotationCursor[cueKey] = (primedIdx + 1) % entries.length;
        persistRotationCursors();
        lastPickedEscapeUrl[cueKey] = matchedUrl;
      }
      return matchedUrl;
    }
  }

  const quotaFiltered = isStudioPreview
    ? entries
    : entries.filter((e) => canPlayVideoSlotInGame(e.slotId, map));
  const allowed = quotaFiltered.length > 0 ? quotaFiltered : entries;

  if (allowed.length === 1) {
    if (advanceCursor) {
      lastPickedEscapeUrl[cueKey] = allowed[0].url;
      if (!isStudioPreview) {
        recordVideoSlotPlayInGame(allowed[0].slotId);
      }
    }
    warmAngelVideoUrlInCache(allowed[0].url);
    return allowed[0].url;
  }

  if (!escapeCursorHydrated[cueKey]) {
    escapeRotationCursor[cueKey] = Math.floor(Math.random() * allowed.length);
    escapeCursorHydrated[cueKey] = true;
    persistRotationCursors();
  }

  if (!advanceCursor) {
    const prev = lastPickedEscapeUrl[cueKey];
    if (prev) {
      const prevClean = stripAssetQuery(prev);
      const found = allowed.find((e) => stripAssetQuery(e.url) === prevClean);
      if (found) {
        warmAngelVideoUrlInCache(found.url);
        return found.url;
      }
    }
    const peeked = allowed[escapeRotationCursor[cueKey] % allowed.length].url;
    warmAngelVideoUrlInCache(peeked);
    return peeked;
  }

  // Avoid playing the exact same escape clip twice in a row when rotating across #1..#N
  let idx = escapeRotationCursor[cueKey] % allowed.length;
  const lastClean = lastPickedEscapeUrl[cueKey] ? stripAssetQuery(lastPickedEscapeUrl[cueKey]!) : '';
  if (allowed.length >= 2 && lastClean && stripAssetQuery(allowed[idx].url) === lastClean) {
    idx = (idx + 1) % allowed.length;
  }
  const chosen = allowed[idx];
  const nextIdx = (idx + 1) % allowed.length;
  escapeRotationCursor[cueKey] = nextIdx;
  escapeCursorHydrated[cueKey] = true;
  persistRotationCursors();
  lastPickedEscapeUrl[cueKey] = chosen.url;
  if (!isStudioPreview) {
    recordVideoSlotPlayInGame(chosen.slotId);
  }
  warmAngelVideoUrlInCache(chosen.url);
  warmAngelVideoUrlInCache(allowed[nextIdx].url);
  return chosen.url;
}

export function resolveActiveEscapeCues(
  text: string | undefined | null,
  clipId?: VoiceClipId | null,
  map: AngelVideoMapPayload = runtimeOverrides,
  advanceCursor = true,
  isStudioPreview = false,
): ResolvedActiveEscapeCue[] {
  const effectiveText = text || (clipId ? CLIP_TEXT[clipId] : '');
  const totalTalkSec = (clipId ? VOICE_CLIP_DURATION_SEC[clipId] : undefined) ?? 5.5;
  const caseId = extractCaseIdFromClip(clipId);
  const detected = detectEscapeCuesInText(effectiveText, totalTalkSec, clipId);

  const candidates: DetectedTextEscapeCue[] = [];

  for (const cueKey of ALL_ESCAPE_CUE_KEYS) {
    if (!isEscapeCueEnabled(cueKey, map)) continue;
    const caseRule = caseId ? map.caseEscapeCues?.[caseId]?.[cueKey] : undefined;
    if (caseRule === 'off') {
      // User unselected this cue on this video in Video Studio!
      continue;
    }

    const naturalCue = detected.find((d) => d.key === cueKey);
    if (naturalCue) {
      candidates.push(naturalCue);
    } else if (caseRule === 'on') {
      // User explicitly selected this cue on this video in Video Studio!
      const ratio = cueKey === 'point_you' ? 0.42 : cueKey === 'point_me' ? 0.52 : 0.66;
      const fallbackWord =
        cueKey === 'point_you' ? 'you' : cueKey === 'point_me' ? 'me' : 'button';
      const forcedWordSec = Number(
        Math.max(0.55, Math.min(totalTalkSec - 0.65, totalTalkSec * ratio)).toFixed(2),
      );
      candidates.push({
        key: cueKey,
        matchedPhrase: fallbackWord,
        focalWord: fallbackWord,
        charIndex: 0,
        progressRatio: ratio,
        spokenWordSec: forcedWordSec,
        estimatedTriggerSec: Number(
          Math.max(0.03, forcedWordSec - ESCAPE_IDEAL_PRE_ROLL_SEC).toFixed(2),
        ),
        forcedByOverride: true,
      });
    }
  }

  candidates.sort((a, b) => a.spokenWordSec - b.spokenWordSec);

  const result: ResolvedActiveEscapeCue[] = [];
  let prevSpokenWordSec = -10;

  for (let i = 0; i < candidates.length; i++) {
    const cue = candidates[i];
    const url = pickEscapeVideoForCue(cue.key, map, advanceCursor, isStudioPreview);
    if (!url) continue;

    const videoApexSec = getEscapeVideoApexSec(url, cue.key, map);
    const fullLengthNoCut = isVideoUrlPlayToEnd(url, map);
    const idealLeadSec = fullLengthNoCut
      ? videoApexSec
      : Math.min(videoApexSec, ESCAPE_IDEAL_PRE_ROLL_SEC);
    const minTriggerSec = result.length === 0 ? 0.03 : prevSpokenWordSec + 0.36;
    const rawTrigger = Math.max(minTriggerSec, cue.spokenWordSec - idealLeadSec);
    const clampedTrigger =
      cue.spokenWordSec > minTriggerSec + 0.14
        ? Math.min(rawTrigger, cue.spokenWordSec - 0.14)
        : minTriggerSec;
    const estimatedTriggerSec = Number(Math.max(0.03, clampedTrigger).toFixed(2));
    const actualLeadSec = Math.max(0.12, cue.spokenWordSec - estimatedTriggerSec);
    const videoStartSeekSec = fullLengthNoCut
      ? 0
      : Number(Math.max(0, videoApexSec - actualLeadSec).toFixed(2));

    result.push({
      ...cue,
      estimatedTriggerSec,
      videoUrl: url,
      videoApexSec,
      videoStartSeekSec,
    });
    prevSpokenWordSec = cue.spokenWordSec;
  }

  return result;
}

export function isGroupUsingDefaultLipSync(
  group: AngelExpressionGroup,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  const lip = map.lipSync || { defaultEnabled: true, groups: {}, cases: {} };
  const gRule = lip.groups[group];
  if (gRule === 'on') return true;
  if (gRule === 'off') return false;
  return lip.defaultEnabled !== false;
}

export function isCaseUsingDefaultLipSync(
  caseId: CommentaryCaseId,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  const lip = map.lipSync || { defaultEnabled: true, groups: {}, cases: {} };
  const cRule = lip.cases[caseId];
  if (cRule === 'on') return true;
  if (cRule === 'off') return false;
  const group = CASE_TO_GROUP[caseId];
  return group ? isGroupUsingDefaultLipSync(group, map) : lip.defaultEnabled !== false;
}

export function resolveDefaultSpeakingLipVideo(): string {
  return withAssetBuildVersion(runtimeOverrides.defaultSpeaking || ANGEL_DEFAULT_SPEAKING_VIDEO_SRC);
}

/**
 * Returns true if Chess Angel should morph into `Default Speaking Lip` whenever a custom/group
 * speaking video ends while she still has spoken words remaining.
 * Always true for every spoken message (only `seduction` is music/dance without spoken voice).
 */
export function shouldExtendWithDefaultLipSync(clipId?: VoiceClipId | null): boolean {
  const caseId = extractCaseIdFromClip(clipId);
  if (caseId === 'seduction' || caseId === 'angel_muted') return false;
  if (caseId && !isCaseUsingDefaultLipSync(caseId)) return false;
  return true;
}

export function getCaseSlotKeys(
  caseId: CommentaryCaseId,
): readonly [CommentaryCaseId, CaseAlternativeSlotKey] {
  return [caseId, `${caseId}_2`];
}

export function getCaseSlotEntries(
  caseId: CommentaryCaseId,
  map: AngelVideoMapPayload = runtimeOverrides,
): Array<{ key: AnyCaseSlotKey; num: number; url: string }> {
  const found: Array<{ key: AnyCaseSlotKey; num: number; url: string }> = [];
  for (const [k, u] of Object.entries(map.cases || {})) {
    if (!u) continue;
    const num = parseCaseSlotNumber(caseId, k);
    if (num >= 1) {
      found.push({ key: k as AnyCaseSlotKey, num, url: u });
    }
  }
  found.sort((a, b) => a.num - b.num);
  return found;
}

export function caseHasAlternativeSlotUI(
  caseId: CommentaryCaseId,
  map: AngelVideoMapPayload = runtimeOverrides,
): boolean {
  return (
    MULTI_SLOT_CASE_IDS.has(caseId) ||
    DYNAMIC_MULTI_SLOT_CASE_IDS.has(caseId) ||
    getCaseSlotEntries(caseId, map).some((e) => e.num >= 2)
  );
}

export function getSeductionCaseEntries(
  map: AngelVideoMapPayload = runtimeOverrides,
): Array<{ key: AnyCaseSlotKey; num: number; url: string }> {
  return getCaseSlotEntries('seduction', map);
}

/**
 * Returns the active custom .mp4 pool attached to `caseId` (`#1`, `#2`, ..., `#N`).
 */
export function getCaseVideoPool(
  caseId: CommentaryCaseId,
  map: AngelVideoMapPayload = runtimeOverrides,
): string[] {
  const pool: string[] = [];
  for (const item of getCaseSlotEntries(caseId, map)) {
    if (!pool.includes(item.url)) {
      pool.push(item.url);
    }
  }
  return pool;
}

/**
 * Primes a specific case video slot URL (`#1`, `#2`, ..., `#N`) so clicking `Test` or uploading
 * an alternative slot in Video Studio previews that exact video immediately.
 */
export function primeNextCaseSlotPreview(
  caseId: CommentaryCaseId,
  preferredUrl?: string,
): void {
  if (preferredUrl) {
    primedCasePreviewUrl[caseId] = preferredUrl;
  } else {
    delete primedCasePreviewUrl[caseId];
  }
}

function applySeductionSlotAudioForKey(key: string, map: AngelVideoMapPayload): void {
  const slotAudio =
    map.seductionAudioUrl || map.seductionAudioVariants?.[key] || ANGEL_SEDUCTION_AUDIO_SRC;
  setNextSeductionPlaybackAudio(slotAudio);
  const slotDur = map.seductionAudioDuration ?? map.seductionAudioDurations?.[key];
  if (typeof slotDur === 'number' && Number.isFinite(slotDur) && slotDur > 0) {
    VOICE_CLIP_DURATION_SEC.seduction_v1 = slotDur;
    VOICE_CLIP_DURATION_SEC.seduction_v2 = slotDur;
    VOICE_CLIP_DURATION_SEC.seduction_v3 = slotDur;
  }
}

function pickCaseVideoFromPool(
  caseId: CommentaryCaseId,
  map: AngelVideoMapPayload,
  triggerKey?: string,
): string | null {
  const entries: Array<{ key: string; slotId: string; url: string; isSecondary: boolean }> = [];

  for (const entry of getCaseSlotEntries(caseId, map)) {
    const cleanUrl = stripAssetQuery(entry.url);
    if (!entries.some((e) => stripAssetQuery(e.url) === cleanUrl)) {
      entries.push({
        key: entry.key,
        slotId: `case:${entry.key}`,
        url: entry.url,
        isSecondary: entry.num >= 2,
      });
    }
  }

  if (entries.length === 0) return null;

  const isStudioPreview = Boolean(triggerKey?.startsWith('preview:'));
  const hasMultiSlots = entries.length >= 2 || MULTI_SLOT_CASE_IDS.has(caseId);

  const primed = primedCasePreviewUrl[caseId];
  if (primed) {
    const primedClean = stripAssetQuery(primed);
    const primedIdx = entries.findIndex((e) => stripAssetQuery(e.url) === primedClean);
    if (primedIdx >= 0) {
      const primedEntry = entries[primedIdx];
      if (caseId === 'seduction') {
        applySeductionSlotAudioForKey(primedEntry.key, map);
      }
      if (!triggerKey || triggerKey !== lastCaseTriggerKey[caseId]) {
        delete primedCasePreviewUrl[caseId];
        caseRotationCursor[caseId] = (primedIdx + 1) % entries.length;
        persistRotationCursors();
        if (triggerKey) {
          lastCaseTriggerKey[caseId] = triggerKey;
        }
        lastPickedCaseUrl[caseId] = primedEntry.url;
      }
      return primedEntry.url;
    }
  }

  if (triggerKey && triggerKey === lastCaseTriggerKey[caseId]) {
    const prev = lastPickedCaseUrl[caseId];
    if (prev) {
      const prevClean = stripAssetQuery(prev);
      const matched = entries.find((e) => stripAssetQuery(e.url) === prevClean);
      if (matched) {
        return matched.url;
      }
    }
  }

  // Note: For single-slot cases, `case:<caseId>` is already gated at commentary creation time
  // (`canPlayCaseInGame`), so only enforce separate sub-slot quotas when multiple slots are used.
  // If all sub-slots reach a soft cap while the case itself still triggers, keep rotating all attached
  // alternatives rather than silently dropping back to generic lip-sync.
  const quotaFiltered =
    isStudioPreview || !hasMultiSlots
      ? entries
      : entries.filter((e) =>
          e.isSecondary
            ? canPlayVideoSlotInGame(e.slotId, map)
            : getVideoSlotMaxPlays(`${e.slotId}_primary`, map) !== null
              ? canPlayVideoSlotInGame(`${e.slotId}_primary`, map)
              : true,
        );
  const allowed = quotaFiltered.length > 0 ? quotaFiltered : entries;

  if (allowed.length === 1) {
    const only = allowed[0];
    if (caseId === 'seduction') {
      applySeductionSlotAudioForKey(only.key, map);
    }
    if (triggerKey && triggerKey !== lastCaseTriggerKey[caseId]) {
      lastCaseTriggerKey[caseId] = triggerKey;
      if (!isStudioPreview && hasMultiSlots) {
        recordVideoSlotPlayInGame(only.isSecondary ? only.slotId : `${only.slotId}_primary`);
      }
    }
    lastPickedCaseUrl[caseId] = only.url;
    warmAngelVideoUrlInCache(only.url);
    return only.url;
  }

  // On fresh sessions / Private Browsing / WebViews with no saved cursor yet, pick randomly across
  // all attached slots (`#1..#N`) so `intro_2`, `warn_fork_2step_2`, `seduction_2..6`, etc. have equal
  // probability from session 1, and strictly alternate/rotate (`#1 -> #2 -> ...`) on every subsequent trigger!
  let cursor = caseRotationCursor[caseId];
  if (cursor === undefined) {
    cursor =
      (RANDOM_FIRST_THEN_ALTERNATE_CASE_IDS.has(caseId) || allowed.length > 1)
        ? Math.floor(Math.random() * allowed.length)
        : 0;
  }
  let idx = cursor % allowed.length;
  const prevPickedClean = lastPickedCaseUrl[caseId]
    ? stripAssetQuery(lastPickedCaseUrl[caseId]!)
    : '';
  if (
    allowed.length >= 2 &&
    prevPickedClean &&
    stripAssetQuery(allowed[idx].url) === prevPickedClean
  ) {
    idx = (idx + 1) % allowed.length;
  }
  const chosen = allowed[idx];
  const nextIdx = (idx + 1) % allowed.length;
  caseRotationCursor[caseId] = nextIdx;
  persistRotationCursors();
  if (caseId === 'seduction') {
    applySeductionSlotAudioForKey(chosen.key, map);
  }
  if (triggerKey) {
    lastCaseTriggerKey[caseId] = triggerKey;
  }
  if (!isStudioPreview && hasMultiSlots) {
    recordVideoSlotPlayInGame(chosen.isSecondary ? chosen.slotId : `${chosen.slotId}_primary`);
  }
  lastPickedCaseUrl[caseId] = chosen.url;
  warmAngelVideoUrlInCache(chosen.url);
  warmAngelVideoUrlInCache(allowed[nextIdx].url);
  return chosen.url;
}

/**
 * Resolves the silent 3:4 portrait video to play while Chess Angel is delivering `clipId`,
 * or returns `null` when that saying/group is configured to stay in Idle / Quiet Listening (no lip-sync).
 * Priority:
 *   1. Custom uploaded per-saying .mp4 (`#1` / `#2` alternating per `triggerKey` when 2 slots are attached)
 *   2. Per-saying Lip-Sync toggle ('on' -> Default Lip-Sync unless built-in case exists; 'off' -> Idle Only)
 *   3. Built-in per-saying .mp4
 *   4. Custom / built-in per-group .mp4
 *   5. Per-group Lip-Sync toggle ('on' -> Default Lip-Sync, 'off' -> Idle Only)
 *   6. Global Default Lip-Sync fallback (true -> Default Lip-Sync, false -> Idle Only)
 */
export function resolveAngelSpeakingVideo(
  clipId?: VoiceClipId | null,
  triggerKey?: string,
): string | null {
  const defaultSpeakSrc = resolveDefaultSpeakingLipVideo();
  const caseId = extractCaseIdFromClip(clipId);

  // Stages 3..17 of tree_browse are short follow-ups without "I am a computer", so use continuous
  // live lip-sync directly from t=0.0s instead of the 5.2s cyborg-reveal video.
  if (
    !triggerKey?.startsWith('preview:') &&
    clipId &&
    clipId.startsWith('tree_browse_v') &&
    clipId !== 'tree_browse_v1' &&
    clipId !== 'tree_browse_v2'
  ) {
    return defaultSpeakSrc;
  }

  if (caseId) {
    const runtimeCase = pickCaseVideoFromPool(caseId, runtimeOverrides, triggerKey);
    if (runtimeCase) return runtimeCase;

    const staticCase = ANGEL_CASE_VIDEO_MAP[caseId];
    if (staticCase) {
      return withAssetBuildVersion(staticCase);
    }

    const group = CASE_TO_GROUP[caseId];
    if (group) {
      const groupSlotId = `group:${group}`;
      const isPreview = Boolean(triggerKey?.startsWith('preview:'));
      const runtimeGroup = runtimeOverrides.groups[group];
      const staticGroup = ANGEL_GROUP_VIDEO_MAP[group];
      const candidateGroupUrl = runtimeGroup || staticGroup;
      if (candidateGroupUrl) {
        const sameTrigger = Boolean(triggerKey && triggerKey === lastGroupTriggerKey[group]);
        if (isPreview || sameTrigger || canPlayVideoSlotInGame(groupSlotId)) {
          if (triggerKey && !sameTrigger) {
            lastGroupTriggerKey[group] = triggerKey;
            if (!isPreview) {
              recordVideoSlotPlayInGame(groupSlotId);
            }
          }
          return candidateGroupUrl;
        }
      }
    }
  }

  // Every spoken message without a special video clip attached ALWAYS plays lip movements.
  return defaultSpeakSrc;
}

/**
 * Pre-resolves the exact speaking video & audio timing for a human-move commentary message
 * (`lost_queen`, `player_check`, `seduction` #1..#N, `undo-offer`) before `opponentSpeech.playClip`
 * runs, ensuring multi-slot seduction audio is armed and the AI engine holds its reply turn
 * until the full reaction video/audio completes (unless developer explicitly unlocked No-Cut).
 */
/**
 * Returns the next seduction portrait video URL in smooth round-robin order across all configured
 * seduction slots (`seduction`, `seduction_2`..`seduction_N`), wrapping seamlessly back to `#1`
 * so Chess Angel's seduction animation continuously flows and never freezes onto a still frame.
 */
export function pickNextSeductionCaseVideo(currentUrl?: string | null): string {
  const entries = getSeductionCaseEntries(runtimeOverrides);
  const pool: string[] = [];
  for (const s of entries) {
    if (s.url && !pool.some((u) => stripAssetQuery(u) === stripAssetQuery(s.url))) {
      pool.push(s.url);
    }
  }
  if (pool.length === 0) {
    return withAssetBuildVersion(ANGEL_CASE_VIDEO_MAP.seduction || resolveAngelIdleVideo());
  }
  if (pool.length === 1) {
    warmAngelVideoUrlInCache(pool[0]);
    return pool[0];
  }
  const cleanCur = currentUrl ? stripAssetQuery(currentUrl) : '';
  const curIdx = cleanCur ? pool.findIndex((u) => stripAssetQuery(u) === cleanCur) : -1;
  // IMPORTANT: Do NOT advance `caseRotationCursor.seduction` during continuous post-EOF looping!
  // Otherwise, when `#1` finishes 0.45s before the AI engine commits its reply move, this loop
  // transition would advance `caseRotationCursor.seduction` past `#2` (`#4`, `#6`) and skip even slots!
  const nextIdx =
    curIdx >= 0 ? (curIdx + 1) % pool.length : (caseRotationCursor.seduction ?? 0) % pool.length;
  const nextUrl = pool[nextIdx];
  warmAngelVideoUrlInCache(nextUrl);
  warmAngelVideoUrlInCache(pool[(nextIdx + 1) % pool.length]);
  return nextUrl;
}

export function prepareHumanCommentaryPlayback(
  clipId: VoiceClipId,
  triggerKey: string,
): {
  videoUrl: string | null;
  videoSec: number;
  audioSec: number;
  playToEnd: boolean;
} {
  const videoUrl = resolveAngelSpeakingVideo(clipId, triggerKey);
  const videoSec = videoUrl ? getVideoFileDurationSec(videoUrl, runtimeOverrides) ?? 0 : 0;
  const audioSec = clipId.startsWith('seduction_') ? 0 : VOICE_CLIP_DURATION_SEC[clipId] ?? 0;
  const playToEnd = isUtterancePlayToEnd(
    videoUrl,
    clipId,
    runtimeOverrides,
    videoSec || undefined,
  );
  return { videoUrl, videoSec, audioSec, playToEnd };
}

let backgroundPrewarmerStarted = false;

/**
 * Hydrates an already-cached local device `Blob` into an instant zero-latency `blob:` handle in RAM
 * without opening any `<video>` / `MediaCodec` decoder or triggering any network request.
 */
export function warmAngelVideoUrlInCache(url?: string | null): void {
  if (!url || typeof window === 'undefined') return;
  void getOrCreateStudioDeviceBlobUrl(url);
}

export function startAngelMediaBackgroundPrewarmer(): void {
  if (typeof window === 'undefined' || backgroundPrewarmerStarted) return;
  backgroundPrewarmerStarted = true;
  syncStudioRuntimeUrlsForPreload(
    collectRuntimeMapMediaUrls(runtimeOverrides),
    runtimeOverrides.videoSizes,
  );
  startStudioMediaDevicePreloader();
}

const STUDIO_UNBAKED_COUNT_STORAGE_KEY = 'chess_angel_studio_unbaked_count_v1';
const studioUnbakedListeners = new Set<() => void>();
let studioUnbakedCount = (() => {
  if (typeof window === 'undefined') return 0;
  try {
    const raw = window.sessionStorage.getItem(STUDIO_UNBAKED_COUNT_STORAGE_KEY);
    const n = raw ? Number(raw) : 0;
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
})();

function persistStudioUnbakedCount(count: number): void {
  studioUnbakedCount = Math.max(0, Math.floor(count));
  if (typeof window !== 'undefined') {
    try {
      if (studioUnbakedCount > 0) {
        window.sessionStorage.setItem(STUDIO_UNBAKED_COUNT_STORAGE_KEY, String(studioUnbakedCount));
      } else {
        window.sessionStorage.removeItem(STUDIO_UNBAKED_COUNT_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
  }
  studioUnbakedListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function getStudioUnbakedCount(): number {
  return studioUnbakedCount;
}

export function markStudioChangeUnbaked(): void {
  persistStudioUnbakedCount(studioUnbakedCount + 1);
}

export function clearStudioUnbakedChanges(): void {
  persistStudioUnbakedCount(0);
}

export function subscribeStudioUnbaked(listener: () => void): () => void {
  studioUnbakedListeners.add(listener);
  return () => {
    studioUnbakedListeners.delete(listener);
  };
}

export interface BakeAllAngelStudioResult {
  ok: boolean;
  bakedVideos: number;
  bakedAudio: number;
  bakedAt: number;
}

export async function bakeAllAngelStudioAssets(): Promise<BakeAllAngelStudioResult> {
  const res = await fetch('/api/angel-videos/bake-all', {
    method: 'POST',
    headers: buildStudioAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ bakeAll: true }),
  });
  handleUnauthorizedStudioResponse(res);
  if (!res.ok) {
    throw new Error('Failed to save & bake all Studio videos');
  }
  const payload = (await res.json()) as {
    ok: boolean;
    bakedVideos: number;
    bakedAudio: number;
    bakedAt: number;
    map?: Partial<AngelVideoMapPayload>;
  };
  if (payload.map) {
    runtimeOverrides = normalizeMapPayload(payload.map);
    notifyListeners();
  }
  clearStudioUnbakedChanges();
  return {
    ok: Boolean(payload.ok),
    bakedVideos: payload.bakedVideos || 0,
    bakedAudio: payload.bakedAudio || 0,
    bakedAt: payload.bakedAt || Date.now(),
  };
}


