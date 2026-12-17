// Public entry point: export here the types and schemas shared by api and web.
export interface HealthStatus {
  status: 'ok';
}

export * from './auth.js';
export * from './bookings.js';
export * from './booking-updates.js';
export * from './primitives.js';
export * from './slots.js';
export * from './hikers.js';
export * from './staff-bookings.js';
export * from './floor.js';
export * from './hikes.js';
export * from './hike-alerts.js';
export * from './menus.js';
export * from './menu-format.js';
export * from './meals.js';
