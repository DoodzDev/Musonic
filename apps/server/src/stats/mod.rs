//! Listening statistics (ADR-038): the plays of one account over a period, counted in the
//! time zone of the device that asks, so a play at half past midnight lands on its own day.
//! Pure functions: the routes read the plays, these count them.

pub mod aggregate;
pub mod period;

pub use aggregate::{Play, aggregate};
pub use period::{Bounds, Period, bounds, zone};
