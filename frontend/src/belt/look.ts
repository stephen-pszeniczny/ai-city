// Every "how much" for the 3D belt in one place.
// To tone something down, lower its number and reload the page.
import type { BuildingId } from "../api";
import type { QualityLevel } from "./quality";

export const LOOK = {
  /** Scene quality: "high" (default) or "balanced" (lighter on the GPU). Change it and reload. */
  quality: { level: "high" as QualityLevel },
  /** Beyond this distance (scene units) desks and robots switch to their simpler version. */
  farDetailDistance: 22,

  robot: {
    /** Visor and antenna glow (0 = off, 1 = full). */
    glowStrength: 1.0,
    /** Size of the gentle idle bob. */
    bob: 1.0,
    /** How often it changes action (lower = calmer, longer actions). */
    busyness: 1.0,
    /** Share of actions that are just for fun: spinning, waving, stretching. */
    funActions: 0.15,
  },

  /** The small rocks between the asteroids (counts drop on Balanced). */
  belt: {
    rocks: 900,
    /** Different pebble shapes. */
    shapes: 8,
    /** Share of rocks that glow and pulse slowly (0 = none). */
    glowShare: 0.08,
    /** Scales every rock's size (1 = as designed). */
    sizeSpread: 1,
  },

  /** Desk gadgets: the toy rocket, mail drone, radar and so on. */
  gadgets: { enabled: true, speed: 1.0 },
  /** How high the hologram floats above the asteroid's deck. */
  hologramHeight: 3.2,

  station: {
    /** Moving bars, gauges and waveforms on the wall panels. */
    wallPanelMotion: 1.0,
    blinkingLights: 1.0,
    /** The station's outside. */
    exterior: {
      /** Glow of the holographic light strips, hub lines and halos (0 = off, 1 = full). */
      holoGlow: 1,
      /** Thin glowing strips with slow travelling highlights along the ring and hallways. */
      lightStrips: true,
      /** Brightness of the antennas' blinking tips (0 = off, 1 = full). */
      antennaBlink: 1,
    },
    /** The Vault's armoured outside. */
    vault: {
      /** Glow of the emblem, wheel gleam, status lights and hologram (0 = all off, 1 = full). */
      glow: 1,
      /** Speed of the wheel's slow turn (0 = held still). */
      wheelSpin: 1,
      /** Speed of the hovering bar chart and tilting ring (0 = held still). */
      hologramMotion: 1,
    },
    /** The hub's inside (between the hatch and the two hallways). */
    hub: {
      /** Speed of the navigation column's turning star map and orbit rings (0 = held still). */
      holoMotion: 1,
      /** Recessed glowing strips along the hub's walls (false = none). */
      lightStrips: true,
    },
  },

  /** The robots' rooms: the open desks on the asteroids. */
  interiors: {
    desk: {
      /** Glow of the round pad's edge (0 = off; scales down with the quality level). */
      padEdgeGlow: 0.9,
      /** Brightness of the two side monitors' screens (1 = as drawn). */
      sideMonitorBrightness: 1.0,
      /** Glow of the thin light under the desk's front edge (0 = off). */
      deskTrimLight: 1.0,
    },
    deskItems: {
      /** Glow of the data crystal and the lit edges of the little desk items (0 = off). */
      glow: 1.0,
      /** Size of the little personal desk items (1 = as designed; keep at 1 or less to clear the desk). */
      size: 1.0,
      /** Strength of the soft halo round the career desk's floating orb (0 = off; Balanced scales it by effectScale). */
      orbHalo: 0.45,
      /** How far the orb bobs up and down, in desk-item units (0 = still). */
      orbBob: 0.012,
    },
    room: {
      /** Brightness of the warm ceiling cove light strips (0 = off). */
      coveLight: 1.0,
      /** Glow round the windows, on the wall (0 = off; High only, Balanced skips it). */
      windowGlow: 0.35,
      /** Brightness of the wall displays (1 = as drawn). */
      panelBrightness: 1.0,
      /** Brightness of the thin light strips in the walls, floor and desk. */
      stripLight: 1.0,
      /** How far below the ceiling the warm key light hangs (higher = no hot spot on the ceiling). */
      keyLightDrop: 1.0,
      /** Brightness of the warm key light. */
      keyLight: 4,
    },
    chair: {
      /** How far the chair back tilts per radian the robot leans back (1 = the same angle). */
      backFollow: 1.6,
    },
  },

  warmUp: {
    /** How long after the belt appears to quietly prepare the station's inside. */
    interiorAfterMs: 1500,
  },
  flights: {
    toAsteroidSeconds: 3,
    /**
     * Belt → Mission Control or the Vault, flying time only: the hatch hold (and,
     * the first time, the vault door greeting) come on top. A target: a flight gets
     * whatever more it needs to stay within the smoothness limits and ease in and
     * out, so from the home view it takes about 6.8 s with the hold.
     */
    toStationSeconds: 4.9,
    /** Mission Control or the Vault → belt (no stop: the hatch door is already open).
     * A target too: from the home view it takes about 5.7 s. */
    fromStationSeconds: 4.4,
    /** Mission Control ↔ the Vault, through the hallways and hub (long enough for the limits below). */
    roomToRoomSeconds: 5.3,
    /** How far ahead along a station route the camera looks (station units). */
    lookAhead: 3.5,
    /** The hatch door on the way in: the camera waits at the dock while it opens. */
    hatchDoor: {
      /** Seconds the camera holds still at the dock: the final half of the door's opening. */
      holdSeconds: 0.7,
      /** Seconds the door takes to slide open. */
      openSeconds: 1.4,
      /** Seconds before the hold starts that the door starts opening, so the camera
       * arrives with it about half open. lead + hold must be at least openSeconds,
       * so the door is fully open before the camera moves on. */
      openLeadSeconds: 0.7,
      /** Seconds the door takes to slide shut after a flight out passes it. */
      closeSeconds: 1.0,
      /** How open (0 to 1) the door must be before the inside shows through it. */
      viewFrom: 0.05,
      /** The camera's near plane while it lines up with the open hatch: close, so it
       * doesn't cut through the door's rim (or the view inside) before the camera is in. */
      nearPlane: 0.05,
      /** How far out from the hatch (along its axis) that close near plane starts. */
      nearPlaneFrom: 4.5,
    },
    /**
     * Inside the hull (after the hatch hold going in) a flight may use the limits
     * below times this, so the stretch from the dock to the hallway is a little
     * quicker (owner's choice). Outside the hull the limits hold as they are.
     */
    insideBoost: 1.15,
    /** Seconds over which every push and brake builds up, so none starts with a jolt. */
    easeSeconds: 0.4,
    /** Inside the station on the way in: how far the speed may climb back after a dip
     * (1 = not at all). */
    insideSurge: 1.15,
    /** Smoothness limits every station flight stays under (routes are planned to them; tests check them). */
    limits: {
      /** Hardest push or brake, units per second squared: stops the camera lurching. */
      maxSpeedChange: 72,
      /** Fastest the view may turn, radians per second: stops whipping and sickness. */
      maxTurnRate: 1.8,
      /** Hardest start or stop of a turn, radians per second squared: stops jerky turns. */
      maxTurnRateChange: 10,
    },
  },

  earth: {
    cityLights: 1.0,
    cloudSpeed: 1.0,
    /** Size of the painted Earth maps (1 = 1536 pixels wide, a little smaller on Balanced). */
    textureScale: 1,
    /** How dramatic the atmosphere glow is at night (1 = as before). Day is unchanged. */
    nightGlow: 1.4,
    /** City lights switch on one by one as night arrives (and off again at dawn). */
    lightWave: {
      /** How much of the night each light's switch-on is spread over (0..1). */
      spread: 0.6,
      /** How much earlier the brightest cities come on than the dimmest. */
      megacityLead: 0.25,
      /** Soft width of each light's switch. */
      edge: 0.06,
      /** Earliest night amount any light comes on at, so none is lit in full day. */
      floor: 0.05,
      /** Light-map texels per switch cell: the glow is blurred, so a city switches as one block. */
      cellTexels: 4,
    },
  },

  space: {
    /** Small distant planets and a second galaxy in the far sky. */
    planets: {
      enabled: true,
      /** Brightness of the planets and the galaxy (1 = as designed, 0 = invisible). */
      brightness: 1,
      /** How open the gas giant's ring looks, radians from edge-on. */
      ringTilt: 0.35,
    },
    /** The distinct nebula clouds in the far sky. */
    nebula: {
      /** Cloud brightness (1 = as designed, 0 = invisible). */
      brightness: 1,
      /** How fast the clouds drift (1 = as designed, 0 = still). */
      drift: 1,
      /** Colour strength (1 = as designed, 0 = grey). */
      colour: 1,
    },
  },

  dayNight: {
    /** Seconds the sunset/sunrise fade takes when it switches while you watch. */
    fadeSeconds: 20,
    /** Seconds the fade takes after pressing the sky switch (quicker, so it feels responsive). */
    buttonFadeSeconds: 3,
    /** Sunlight left at night (day is 3.4). Higher = lighter nights. */
    nightSunStrength: 0.3,
    /** Soft fill light from the viewer's side at night (day is 0.55); keeps asteroid colours readable. */
    nightFillStrength: 1.3,
    /** Earth's blue glow on the station at night (day is 0.75). Same as day keeps the look unchanged. */
    earthshineNightStrength: 0.75,
    /** The least light night may have, as a share of day's total light (0.45 = never below 45%). */
    minNightReadability: 0.45,
    /** How much brighter the stars are at night (1 = same as day). */
    nightStarBrightness: 1.6,
    /** How much brighter the station's windows glow at night (1 = same as day). */
    stationLightGlow: 1.8,
    /** Moon brightness at night (0 = hidden, 1 = full). */
    moonBrightness: 1.0,
    /** Moon size (1 = the original small moon; bigger shows its craters better). */
    moonSize: 1.4,
  },
  notifications: {
    /** Seconds the shuttle takes to cross the screen. */
    flightSeconds: 7,
    /** Seconds between one shuttle leaving and the next arriving. */
    gapSeconds: 1.5,
    /** Rocket size (1 = about a sixth of the station's length). */
    rocketSize: 1.0,
    /** Engine fire and smoke from the shuttle's nozzles (0 = off, 1 = full). */
    glowStrength: 1.0,
    /** The shuttle's trail: particles (halved on Balanced) and puffs a second from each nozzle. */
    trailCapacity: 400,
    emitPerSec: 30,
    /** The robot at the window turns its head this far each way (radians), this many times a second. */
    headTurnAngle: 0.55,
    headTurnHz: 0.15,
    /** Longest banner title before it's cut with "…". */
    bannerMaxChars: 48,
    /** The hologram projector's light cone: how bright it is by day (0 = off), soft so the text stays crisp. */
    coneOpacity: 0.26,
    /** Share of that brightness left at night (the text is the same, so the cone is dimmer than it). */
    coneNightShare: 0.55,
    /** The banner flickers in for this many seconds when the shuttle appears, once per trip. */
    flickerSeconds: 0.45,
    /** Seconds each reminder shows in the ticker before the next. */
    tickerSecondsPerItem: 6,
    /** With reduced motion: seconds the banner shows at the top instead of a flight. */
    reducedMotionBannerSeconds: 5,
    /** Shuttles that fly one by one before the rest share one "+N more" shuttle. */
    maxSeparateShuttles: 3,
  },

  /** The full-screen computer pages (stage 8). */
  screens: {
    /** Seconds from the click. The camera lean itself stays FLIGHT_SECONDS. */
    opening: {
      /** The blue glow starts, peaks and ends here. */
      glowStart: 0.75,
      glowPeak: 1.0,
      glowEnd: 1.6,
      /** The page fades in between these two. */
      pageStart: 0.95,
      pageEnd: 1.3,
      /** Seconds for the page to fade out on Back. */
      closeFade: 0.3,
      /** With reduced motion: a plain fade of this length, both ways. */
      reducedFade: 0.2,
    },
    /** Share of the way from the screen camera to the screen that the dive reaches. */
    diveDepth: 0.85,
    /** The push rail's widths (px) and slide time (s). */
    rail: { collapsed: 64, open: 248, seconds: 0.38 },
    /** Seconds numbers take to count through to a new value. */
    countSeconds: 0.8,
    /** Seconds an icon crossfade takes. */
    crossfadeSeconds: 0.6,
    /** The most (px) a rubber-banded edge can stretch. */
    rubberBandMax: 22,
    /** Headroom (px) above the top panels, kept for the snow theme's tree. */
    pageTop: 104,
  },

  /** The seasonal snow theme on the computer pages (stage 8). */
  snow: {
    /** Tallest drift (px) on each kind of top-row panel. */
    maxHeights: { rail: 9, main: 22, small: 16 },
    /** Falling flakes on a page. */
    flakes: 55,
    /** Length (px) of the short thick roll down a panel's side at each corner. */
    cornerRollMin: 10,
    cornerRollMax: 22,
    /** A panel whose flat top is narrower than this (px) gets one smooth mound. */
    narrowFlat: 140,
    /** Where the tree stands along the main panel (0 = left edge, 1 = right edge). */
    treeAt: 0.8,
    /** The snowman scene: seconds per step, where it may stand, and how many chunks it breaks into. */
    snowman: {
      /** It starts once the page has been open this long (at most once per visit). */
      startAfterSeconds: 20,
      /** It stands somewhere between these fractions of the panel width (clear of the tree). */
      stopMin: 0.15,
      stopMax: 0.55,
      push: 3.4,
      pause: 0.35,
      back: 0.6,
      roll: 0.9,
      lift: 1.1,
      settle: 0.25,
      face: 2.24,
      flyOff: 1.6,
      stand: 4.5,
      wobble: 0.5,
      tip: 0.9,
      spread: 3.0,
      merge: 4.0,
      chunks: 7,
    },
  },

  /** The large asteroids' surface: glowing mineral veins and the night-side rim light. */
  asteroids: {
    /** Brightness of the vein glow (0 = off, 1 = as designed). */
    veinGlow: 1,
    /** How much the veins pulse (0 = steady glow, 1 = as designed). */
    veinPulse: 1,
    /** The faint rim light that keeps the rock readable at night (0 = off). */
    rimLight: 1,
    /** How much of the rock's own colour glows at night so its top is not black (0 = off). */
    nightFill: 0.3,
    /** Extra light on warm rocks' shaded side by day, so Shipyard reads orange, not brown (0 = off). */
    warmDayLift: 0.22,
    /** Surface features and landing pads (src/belt/surfaceLayout.ts). */
    features: {
      /** false = no surface features or pads at all. */
      enabled: true,
      /** Brightness of their lights (0 = unlit, 1 = as designed). */
      lights: 1,
      /** Speed of what moves on them: spinning dishes, pulses, blinks (0 = still). */
      motion: 1,
      /** Extra brightness on their glowing parts, on top of `lights` (they must read from the belt). */
      glow: 1.9,
      /** Size of their lamps (1 = as first drawn). */
      lampSize: 1.5,
      /** A model may grow to this times its drawn size to fill its footprint, never past its caps. */
      fill: 1.3,
    },
    /** The holographic haze hanging under each asteroid. */
    haze: {
      /** false = no haze at all. */
      enabled: true,
      /** Brightness of the haze (0 = invisible, 1 = as designed). */
      strength: 1,
      /** How much the layers drift (0 = still). */
      motion: 1,
      /** Brightness of the stacked discs, summed (about 0.5 = a soft glow, 1 = bold). */
      layerAlpha: 0.6,
      /** Brightness of the thin light shaft. */
      shaftAlpha: 0.12,
    },
  },

  /** Upgrades: the pieces each building gains every 10 levels. */
  growth: {
    /** The most an asteroid grows by tier 10 (1 = never grows). */
    maxAsteroidScale: 1.3,
    /** A lower limit for one asteroid, such as { jobs: 1.1 }, if it looks fine smaller. */
    scaleByBuilding: { jobs: 1.18, career: 1.18 } as Partial<Record<BuildingId, number>>,
    /** How big an upgrade piece is drawn, as a fraction of its full size (the owner wants them a little smaller). */
    pieceSize: 0.9,
    /** Glow of the growth pieces' lights (0 = off, 1 = full). */
    pieceGlow: 1.0,
    /** How much the growth pieces move: drones, satellites, moonlets (0 = still). */
    pieceMotion: 1.0,
    /** Seconds a new piece takes to build itself in during an upgrade. */
    buildInSeconds: 2.5,
    /** The rest of the level-up moment, in seconds. */
    moment: {
      /** How long the building view must be still before the moment starts. */
      settleSeconds: 0.6,
      /** The cargo shuttle flies in and docks. */
      dockSeconds: 2.5,
      /** The robot cheers before the new pieces start to build. */
      cheerSeconds: 1.5,
      /** Afterwards the shuttle flies off. */
      departSeconds: 2.2,
      /** How long the card naming the new pieces stays after the moment. */
      bannerSeconds: 7,
    },
  },

  /** Gap between shooting stars, in seconds. */
  shootingStars: { minSeconds: 20, maxSeconds: 60 },

  /** Calm rocket traffic between the asteroids. */
  traffic: {
    /** Fewest and most rockets in the air at once (the sky may be empty). */
    minInAir: 0,
    maxInAir: 3,
    /** Plain rockets (not data rockets) in the air at once, at most. */
    maxPlainInAir: 1,
    /** Seconds between plain launches, the visit out and the way home alike (random in this range). */
    plainEverySec: [45, 90],
    /** Seconds a visitor stays parked in the bay before it flies home (random in this range). */
    stayRangeSec: [90, 200],
    /** Share of the plain launches that are the Post Office's and the station's ambient rockets instead of a visit. */
    ambientShare: 0.2,
    /** Cruise speed, in scene units per second. */
    speed: 7,
    /** Least seconds between two launches, unless the sky would otherwise be empty. */
    launchGapSec: 1.5,
    /** A path is drawn (one per tick) this many seconds before its flight is due. */
    prepSec: 8,
    /** A path drawn this long ago is drawn again before it flies (the world has moved on). */
    staleSec: 15,
    /** An ambient path is kept only if at least this many of five points along it (20% to 80%) are inside the camera's view. */
    crossMinSeen: 3,
    /** Data rockets pooled: in the air or parked in a bay waiting, at most this many. */
    dataRockets: 3,
    /** Data routes that can wait for a free slot. */
    dataQueueMax: 32,
    /** How long a rocket's hover label stays up after the pointer is on it. */
    hoverSeconds: 2.5,
    /** Hover checks run every this many frames. */
    hoverEveryFrames: 3,
    /** Hover hit sphere: this share of the rocket's length, and at least this share of its distance from the camera (so a far rocket can still be found). */
    hoverRadiusLengths: 0.6,
    hoverScreenShare: 0.03,
    /** How far above the rocket the hover label sits (pixels). */
    hoverLabelLift: 22,
    /** How strongly a flight eases in and out (0 = steady speed, 1 = starts and ends at rest). */
    easeEnds: 0.7,
    /** Seconds a rocket takes to lift off a pad (and to settle onto one): it follows the moving pad and stands on it. */
    padLiftSec: 2.5,
    /** Seconds a rocket idles on its pad with its engines lit before it climbs (so a desk view sees it go). */
    holdSec: 1.6,
    /**
     * A rocket leaving its own asteroid's pad starts the climb slowly: for this many seconds after the
     * pause the climb's clock runs up from rest (it would otherwise be out of the desk picture too soon).
     */
    startEaseSec: 4.0,
    /**
     * The Post Office's launch hangars (a level half-circle deck with a rectangle running back into the
     * rock). Sizes are deck units, times seconds. The cradle holds a rocket leaning `lean` radians
     * outward, so its take-off follows that axis.
     */
    hangar: {
      /** Deck radius (the half circle) and half width of the rectangle behind it; deck thickness. */
      deckR: 1.4,
      deckThick: 0.14,
      /** How far the rectangle runs back into the rock, the opening's height above the deck, the portal frame's width. */
      depth: 1.5,
      mouthH: 1.3,
      frame: 0.16,
      /** The cradle: centre outward of the mouth and above the deck, plate radius, lean (radians). */
      cradleZ: 0.95,
      cradleH: 0.32,
      cradleR: 0.55,
      lean: 0.3,
      /** Supports: how far a strut or chain end sinks into the rock; chain anchor height above the deck and how far beside the deck's edge it is. */
      anchorSink: 0.15,
      strutDrop: 1.1,
      chainRise: 0.8,
      chainOut: 0.7,
      /** Seconds a loop of the overhead crane, the cargo cart and the worker takes; the beacon's turn and the work lights' blink. */
      craneSec: 9,
      cartSec: 6.5,
      workerSec: 11,
      beaconSec: 1.6,
      blinkSec: 0.9,
      /** The room beyond the portal runs at least this far (deck units) before the back wall. */
      roomMin: 0.9,
      /** The worker's stride (half the walk's span), bob speed (rad/s) and bob height; a work light's scale lit and unlit and the share of its blink cycle it is lit; the cart lamp's scale at its low. */
      workerStride: 0.5,
      workerBobSpeed: 7,
      workerBobHeight: 0.012,
      blinkOn: 1.3,
      blinkOff: 0.35,
      blinkDuty: 0.4,
      cartLampLow: 0.5,
      /** Brightness of the glow spilling out of the mouth, and its reach over the deck. */
      glow: 0.55,
      glowReach: 1.7,
    },
    /**
     * A visitor bay: a smaller hangar built into the flank of every asteroid but the Post Office, empty until a
     * visitor lands (the dimensions follow `hangar`, in deck units). The cradle sits far enough out for the widest
     * rocket's fins to clear the mouth.
     */
    visitorBay: {
      size: {
        deckR: 1.25,
        deckThick: 0.12,
        depth: 1.1,
        mouthH: 1.0,
        frame: 0.14,
        cradleZ: 1.0,
        cradleH: 0.38,
        cradleR: 0.5,
        lean: 0.3,
        anchorSink: 0.5,
        strutDrop: 0.9,
        chainRise: 0.65,
        chainOut: 0.55,
        roomMin: 0.8,
        strutZ2: 0.45,
        strutIn2: 0.3,
      },
      /** Seconds a loop of a bay's own moving part takes, and its status lamps' blink. */
      partSec: 5,
      blinkSec: 1.1,
      /**
       * The erector beside each bay's launch spot (a data rocket is raised on it), styled per asteroid: the boom's and
       * the tip's palette parts ("steel", "paint", "lit", "dark" and "lamp", "white_lamp", "lit"), the boom's thickness, and
       * whether it is a twin boom (two rails with a lit rung between them).
       */
      erector: {
        career: { boom: "steel", tip: "lamp", thick: 0.06, twin: false },
        jobs: { boom: "lit", tip: "white_lamp", thick: 0.05, twin: true },
        gym: { boom: "paint", tip: "lamp", thick: 0.08, twin: false },
        projects: { boom: "dark", tip: "lit", thick: 0.07, twin: true },
        relationships: { boom: "paint", tip: "white_lamp", thick: 0.05, twin: false },
        library: { boom: "steel", tip: "lit", thick: 0.04, twin: true },
        mail: { boom: "steel", tip: "lamp", thick: 0.06, twin: false },
      } as Record<
        string,
        {
          boom: "steel" | "paint" | "lit" | "dark";
          tip: "lamp" | "white_lamp" | "lit";
          thick: number;
          twin: boolean;
        }
      >,
    },
    /**
     * The Vault's dock port, where the Opportunity Office's data rocket ends its flight: a sleeve lying along
     * the top of the Vault's hull, open at its back (-z) end, closed at its far end. `x` and `y` are its axis in
     * station coordinates, `mouthZ` where its open end is, `length` and `bore` (inside radius) its size, `wall`
     * its thickness. The rocket comes to rest `standoff` in front of the mouth (nose at that distance), arrives at
     * its flight speed and slows to a stop in `slideMin` to `slideMax` seconds with its tail `tailMargin` inside the
     * mouth, engine cut and halo faded; an iris `irisZ` inside the mouth then closes over `irisSec` and only then is
     * the rocket hidden. The iris opens during the last `irisLead` seconds of the flight. `dockHoldSec` is how long the
     * schedule keeps a docking flight counted after its flight (the slide's longest plus the iris, and a little more).
     * `glowBoost` is how much brighter its glow swells (once, early in the slide).
     */
    vaultDock: {
      x: 13.6,
      y: 3.1,
      mouthZ: -1.25,
      length: 3.0,
      bore: 0.56,
      wall: 0.09,
      standoff: 0.5,
      slideMin: 1.2,
      slideMax: 3.5,
      irisSec: 0.7,
      irisZ: 0.08,
      irisLead: 1.2,
      tailMargin: 0.5,
      dockHoldSec: 4.5,
      glowBoost: 1.2,
    },
    /** Seconds before touchdown a landing rocket turns tail-first, and seconds it stays on its pad before it hides. */
    flipSec: 2.4,
    settleSec: 1.2,
    /** Seconds a rocket takes to grow in at a far end or shrink away there (there is no pad). */
    fadeSec: 1.2,
    /** Landing legs: seconds before touchdown they start to unfold, how long they take, how long after lift-off they stay out, and how long they take to fold. */
    legOutBeforeSec: 3.4,
    legOutSec: 1.2,
    legHoldSec: 0.6,
    legInSec: 1.4,
    /** Trail particles for every rocket together (halved on Balanced), and puffs a second from each nozzle. */
    trailCapacity: 480,
    emitPerSec: 26,
    /** How hot the flame is in cruise (1 at lift-off and touchdown). */
    cruiseHeat: 0.55,
    /** Least gap kept between a rocket's path and any asteroid's rock. */
    rockClear: 2.0,
    /** Least gap kept between a rocket and the camera. */
    cameraGap: 4.0,
    /** Colour and glow of the data rocket. */
    dataColor: "#7cf4ff",
    dataGlow: 1.6,
    /** The data rocket reads apart from the grey and asteroid rockets by day and night: a soft pulse of its glow (cycles a second, and how deep: 0.35 is plus or minus 35%), a halo round the hull (size in hull lengths, and its light), and a tinted trail (0 to 1 toward dataColor). */
    dataPulseHz: 0.8,
    dataPulseDepth: 0.35,
    dataHaloScale: 1.5,
    dataHaloOpacity: { day: 0.3, night: 0.7 },
    dataTrailMix: 0.9,
    /**
     * A data rocket's pre-launch, before the usual engine-lit hold: it rolls out of Flight School's visitor hangar
     * lying down on a trolley (`rollSec`), is raised upright onto the bay's launch spot by an erector arm
     * (`erectSec`), and the arm lowers again within the hold (stays up `liftHoldSec`, then `lowerSec`).
     * `lowY` is the lying rocket's axis height above the deck while it is in the mouth (the opening is 1.0 high);
     * `riseFrom` / `riseTo` are the distances the tail has come out past the mouth over which the trolley
     * lifts it clear of the cradle plate (`clear` above it). `profile` is the rocket's reach from its axis at eight
     * stations, tail to nose, folded for the roll and with the legs out for the stand (a test ties them to the built rocket).
     */
    dataRoll: {
      rollSec: 2,
      erectSec: 1.5,
      liftHoldSec: 0.3,
      lowerSec: 1.0,
      lowY: 0.6,
      riseFrom: 0.07,
      riseTo: 0.22,
      clear: 0.04,
      reach: 0.34,
      profile: [0.34, 0.35, 0.17, 0.17, 0.19, 0.11, 0.09, 0.06],
      profileLegs: [0.47, 0.35, 0.17, 0.13, 0.19, 0.11, 0.09, 0.06],
    },
    /** Seconds the fire trail lasts, scaled by fireShare. */
    trailLife: 1.4,
    /** Seconds a smoke puff grows and fades. */
    smokeLife: 3.0,
    /** Fire lasts this share of trailLife, so the hot core stays near the nozzle. */
    fireShare: 0.2,
    /** Fire brightness (bloom picks it up; scaled by the quality level's glow). */
    fireBrightness: 2.8,
    /** Peak opacity of a smoke puff. */
    smokeAlpha: 0.65,
    /** How fast fire and smoke drift back from the nozzle, in scene units per second. */
    fireSpeed: 0.6,
    smokeSpeed: 0.25,
    /** Random sideways wobble of smoke. */
    smokeWobble: 0.12,
    /** Particle sizes: fire starts at fireSize (more when hot) and shrinks; smoke grows to smokeSize. */
    fireSize: 0.32,
    smokeSize: 0.8,
    /** Paths (traffic/trafficPaths.ts). */
    paths: {
      /** How far from the station an ambient rocket's far end is (scene units). */
      farRange: [78, 105],
      /** A return loop reaches this far out from the rock's surface and back. */
      returnReach: [18, 26],
      /** A return loop cruises this long (seconds); the slow start of the climb adds half of startEaseSec to its flight. */
      returnSeconds: [12, 22],
      /** Paths drawn before the safest one is used. */
      tries: 8,
      /** A return loop is drawn up to this many times (its cone-limited arms leave less room than an ambient path's). */
      returnTries: 40,
      /** A visit or homecoming (pad to another asteroid's bay) is drawn up to this many times; the arms are this share of the chord (base, extra); each later try lifts the middle by lift (base, per try) and bows it sideways by up to bow. */
      visitTries: 90,
      /** A flight to the Vault's dock port is drawn up to this many times (it must go round the solar wings and other asteroids, and arrive along the port's axis). */
      dockTries: 90,
      /** ...and drawn again with another seed up to this many times in all until one comes out clear. */
      dockSeeds: 8,
      visitArm: [0.3, 0.2],
      /** A flight that ends at the Vault's dock port takes its arms (a share of the chord, base and extra) longer: it must arrive along the port's axis, from the far side of the station for a start on the other side. */
      dockArm: [0.45, 0.6],
      /** The docking end's arm, in scene units (base, extra) rather than a share of the chord: the final approach lies along the port's axis for about this far, so it comes in clear of the solar wings whatever the start. */
      dockIn: [26, 50],
      visitLift: [1, 2.5],
      visitBow: 8,
      /** A visit's cruise time is its arc over the cruise speed, but at least the first and at most the second of these (the asteroids are only 20 to 40 apart: a bare arc would be a five second hop, shorter than the take-off and landing together). */
      visitSeconds: [10, 30],
      /** Path points checked per path. */
      samples: 100,
      /** The first and last share of a path: the lift-off and landing windows. */
      ends: 0.08,
      /** Paths are drawn clear of the rock and camera limits by this much more, so a later check at a slightly different moment still passes. */
      margin: 0.3,
      /** Inside the lift-off and landing windows the station clearance may be this much less (the pad itself is only 1.35 from the pylon). */
      homeSlack: 0.1,
      /** The largest turn between two samples a path is drawn to (the tests allow 6). */
      headingLimit: 5.2,
      /**
       * A return loop's: its two arms leave straight up the pad's axis (within the cone), and at reduced motion the pad barely
       * moves between take-off and landing, so the loop's top is a near U-turn. The turn is scale-free (longer loops do not ease
       * it) and the best of 120 tries is still 6.13 degrees, so 6 cannot be held: the tests allow 6.5 (worst drawn 6.4).
       */
      returnHeadingLimit: 6.4,
      /** An ambient far end's height above or below the ring plane: base plus up to range. */
      heightBase: 8,
      heightRange: 16,
      /** The share of the pad-to-far-end distance each control arm is: first plus up to extra. */
      armBase: 0.26,
      armExtra: 0.14,
      /** A Post Office pad whose take-off direction (level) is less than this much toward the far end is swapped for a better-facing pad; facingLook is how far ahead (seconds) its turn is read. */
      facingMin: 0.6,
      facingLook: 8,
      /** Later tries may turn an ambient path's far end this many degrees either way. Consecutive seeds start 137 degrees apart, so the 20 degree rule still holds. */
      bearingSwing: 40,
      /** A Post Office take-off on an odd try uses a longer arm (share of the chord): base plus up to extra. */
      shortArmBase: 0.5,
      shortArmExtra: 0.5,
      /** How far a take-off leans toward where it is going: base plus up to range. */
      leadBase: 0.5,
      leadRange: 0.8,
      /** Later tries climb higher: base, per try, and random extra. */
      climbBase: 4,
      climbPerTry: 3.5,
      climbRandom: 6,
      /** Control-point jitter: random size, plus per try. */
      jitterRandom: 20,
      jitterPerTry: 3,
      /** A return loop: arm spread base plus range, the sideways swirl, and the tilt (base, per try, random). */
      loopLeanBase: 0.35,
      loopLeanRange: 0.8,
      swirl: 3,
      tiltBase: 0.1,
      tiltPerTry: 0.22,
      tiltRandom: 0.25,
      /** How strongly a take-off beside a desk camera leans away from it, per try. */
      awayPerTry: 1.6,
      /** ...up to this much (a pad in front of the desk would otherwise lean every arm the same way and tighten the loop). */
      awayMax: 0.6,
      /** A pad within this much more than cameraGap of its desk camera leans away from it. */
      awayReach: 5,
      /** A rocket leaves and lands within this many degrees of straight out of its pad (the tests allow 20). */
      coneDeg: 19,
      /**
       * Each rocket's real reach from its axis at seven stations from tail to nose (legs out): the
       * pad checks use the shape, not one radius. A test ties each to the built rocket.
       */
      rocketProfile: {
        jobs: [0.7, 0.69, 0.68, 0.26, 0.25, 0.19, 0.11],
        mail: [0.69, 0.73, 0.46, 0.44, 0.37, 0.38, 0.33],
        gym: [0.59, 0.58, 0.21, 0.24, 0.24, 0.09, 0.03],
        projects: [0.94, 1.04, 0.77, 0.68, 0.38, 0.25, 0.09],
        relationships: [0.72, 0.68, 0.4, 0.34, 0.34, 0.35, 0.31],
        career: [0.73, 0.7, 0.66, 0.65, 0.28, 0.28, 0.25],
        library: [0.76, 0.75, 0.43, 0.42, 0.43, 0.39, 0.33],
        ambient: [0.76, 0.84, 0.62, 0.55, 0.35, 0.35, 0.31],
      },
      /**
       * How far each rocket reaches from its axis (fins, wings, boosters, legs out), kept clear of
       * the home rock's surface on the way off and on: a return flight uses its own asteroid's
       * rocket, every other flight the widest ambient or data rocket. A test ties each value to
       * the built rocket (at or just above its true reach).
       */
      rocketRadius: {
        jobs: 0.72,
        mail: 0.75,
        gym: 0.62,
        projects: 1.06,
        relationships: 0.74,
        career: 0.75,
        library: 0.78,
        ambient: 0.86,
      },
      /** The tallest thing standing on a deck (banner, hologram, landmark): its height above the deck and its radius. */
      standingHeight: 9,
      standingRadius: 3,
      /** Inside the home window a point may be nearer a desk camera than cameraGap if it is more than this many degrees off the camera's view axis. */
      viewHalfAngle: 60,
    },
  },

  /** Asteroid robots now and then leave the desk for a small job at one of their surface features. */
  robotJobs: {
    /** Glide height above the ground (deck, deck ring or rock), deck units. */
    hover: 0.35,
    /** How far short of a feature's edge the robot stops. */
    standOff: 0.25,
    /** The robot's body as a sphere of this radius, for clearances. */
    bodyRadius: 0.25,
    /** Glide speed out and back, and the fast way home when its asteroid is clicked (units a second). */
    glideSpeed: 0.9,
    rushSpeed: 5.5,
    /** Seconds between jobs across the belt (random in this range). */
    everySec: [120, 300],
    /** Robots out at once, at most, and how often a second one may join. */
    maxOut: 1,
    twoOutShare: 0.1,
    /** Seconds after the camera leaves an asteroid before its robot may go out. */
    cooldownSec: 60,
    /** Seconds: hands lift off the keys, the rise off the chair, the sit back down, hands back on the keys. */
    leadSec: 0.6,
    riseSec: 1.0,
    sitSec: 1.0,
    settleSec: 0.6,
    /** Seconds to speed up from a stop to glide speed (and to slow down again). */
    rampSec: 0.6,
    /** At a stop: seconds for the hands to move into a gesture and back, and to turn round before leaving. */
    gestureEaseSec: 0.6,
    turnSec: 1.2,
    /** A rush home: the quick sit at the chair (seconds). */
    rushSitSec: 0.6,
  },
} as const;

/** How fast small motions run: calmer when the person asked for reduced motion. */
export function motionScale(reduced: boolean): number {
  return reduced ? 0.3 : 1;
}
