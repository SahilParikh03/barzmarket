// Shared types used by app/ and oracle/

export enum MarketPhase {
  Active = 'Active',
  Halted = 'Halted',
  Resolved = 'Resolved',
  Refunded = 'Refunded',
}

export enum OutcomeType {
  Yes = 0,
  No = 1,
}

export interface OracleSource {
  chartRegion: string;    // "us", "global", "gb"
  chartFrequency: string; // "daily", "weekly"
  chartDate: string;      // "2026-02-24"
  chartCategory: string;  // "songs", "albums"
}

export const PROGRAM_ID = 'Bjay4FXWnxa6xt2jkNn2foosjSgv2zdptm49e4CJXNuZ';
export const USDC_DECIMALS = 6;
export const MAX_BET_USDC = 100; // $100 per market
