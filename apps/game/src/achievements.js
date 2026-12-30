/** What a player can achieve. The server decides with `isEarned`, and the game shows the rest. */

export const FAR_DRIFT = 8; // metres without power. From full speed the boat coasts 11.5 m, and 8 leave time to level a phone.
const EXPLORED = 10, VOYAGE = 50_000;
export const CROSSING = 'Okrika';

/**
 * `icon` is drawn with lines on 24 by 24. `isEarned` gets what the server knows of the player: `metres` sailed, `places` that they
 * discovered, whether they `crossed`, whether they ever `drifted` that far and made a `cleanRun`,
 * and whether they ever stepped into a `blue` boat.
 */
export const ACHIEVEMENTS = [
  { id: 'first-crossing', name: 'First Crossing', how: `Reach ${CROSSING}`, icon: 'M7 16V3l11 4.5L7 12M3 20c2-2 4 2 6 0s4 2 6 0 4 2 6 0', isEarned: ({ crossed }) => crossed },
  { id: 'creek-explorer', name: 'Creek Explorer', how: `Reach ${EXPLORED} places`, icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M16 8l-2.5 5.5L8 16l2.5-5.5z', isEarned: ({ places }) => places >= EXPLORED },
  { id: 'longest-drift', name: 'Longest Drift', how: `${FAR_DRIFT} m, engine off`, icon: 'M3 11h18l-3 5H6zM3 20c2-2 4 2 6 0s4 2 6 0 4 2 6 0M8 7H3M12 4H6', isEarned: ({ drifted }) => drifted },
  { id: 'clean-run', name: 'Clean Run', how: 'Bump-free trip', icon: 'M4 3c2 6-2 12 0 18M20 3c2 6-2 12 0 18M12 5c3 4 3 8 2.5 13h-5C9 13 9 9 12 5', isEarned: ({ cleanRun }) => cleanRun },
  { id: 'delta-voyager', name: 'Delta Voyager', how: `Sail ${VOYAGE / 1000} km`, icon: 'M12 3v6M12 9c0 5-7 5-8 12M12 9c0 5 7 5 8 12M12 9v12', isEarned: ({ metres }) => metres >= VOYAGE },
  { id: 'blue-discovery', name: 'Blue Discovery', how: 'Board a blue boat', icon: 'M3 15h18l-3 5H6zM12 2c-2 3-4 5-4 7a4 4 0 0 0 8 0c0-2-2-4-4-7', isEarned: ({ blue }) => blue },
];

/**
 * What only the game sees, and what else has to be in the same report before the server believes it. A drift is part of the way, and a
 * clean run is one of the trips.
 */
export const FEATS = {
  'longest-drift': ({ metres }) => metres >= FAR_DRIFT,
  'clean-run': ({ visits }) => visits.some(({ isTrip }) => isTrip),
};
