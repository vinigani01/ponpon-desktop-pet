export const PONPON_CONFIG = {
  // Timing constants (seconds)
  SLEEP_INACTIVITY_SEC: 75,
  GREET_AWAY_SEC: 60,
  TRIPLE_CLICK_WINDOW_SEC: 2.0,
  PET_HEART_COOLDOWN_SEC: 0.85,
  AUTONOMOUS_MIN_INTERVAL_SEC: 3.5,
  AUTONOMOUS_MAX_INTERVAL_SEC: 9.0,

  // Visual sizing (logical px at 100% scale)
  BASE_PET_HEIGHT_PX: 165,
  HOUSE_HEIGHT_PX: 132,
  // Seed is noticeably larger (+25% over typical 22px desktop seed) matching Section 12
  SEED_RADIUS_PX: 17,
  BALL_RADIUS_PX: 18,

  // Locomotion speeds (px/sec at 100% scale)
  WALK_SPEED_PX: 115,
  RUN_SPEED_PX: 270,
  ZOOMIES_SPEED_PX: 375,
  GRAVITY_PX: 1950,

  // Edge / hide margins
  EDGE_PADDING_PX: 72,
  HIDE_PEEK_OFFSET_PX: 10,

  // Allowed UI scales
  SCALE_OPTIONS: [0.75, 1.0, 1.25, 1.5] as const,

  // Adaptive quality thresholds
  TARGET_FPS: 60,
  LOW_FPS_THRESHOLD: 38,
  HIGH_FPS_THRESHOLD: 55,

  // Target-relative seed tracking & stepped body-turning thresholds
  SEED_BODY_TURN_ENTER_RAD: 1.12,
  SEED_BODY_TURN_EXIT_RAD: 0.24,
  SEED_CENTERLINE_DEADZONE_PX: 18,
  SEED_SIDE_ENTER_PX: 24,
  SEED_SIDE_EXIT_PX: 10,
  SEED_TURN_DWELL_SEC: 0.14,
  SEED_APPROACH_TURN_ALIGN_RAD: 0.55,

  // Anticipatory hug proximity & hysteresis thresholds (normalized torso-ellipse units & px)
  HUG_ANTICIPATION_ENTER_RADIUS: 1.95,
  HUG_ANTICIPATION_EXIT_RADIUS: 2.35,
  HUG_APPROACH_MIN_SCORE_PX: 12,
  HUG_APPROACH_DWELL_SEC: 0.045,
  HUG_HOVER_DWELL_SEC: 0.16,
  HUG_COOLDOWN_SEC: 2.0,
};
