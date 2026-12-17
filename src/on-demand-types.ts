export type OnDemandBreakdown = {
  mySpendDollars: number;
  othersSpendDollars: number;
  totalSpendDollars: number;
  /** Null for unlimited states: there is no cap to compute a remainder from. */
  remainingDollars: number | null;
  isTeamPool: boolean;
};

export type OnDemandUsage = {
  state: "disabled" | "limited" | "unlimited";
  onDemandEnabled: boolean;
  spendDollars: number;
  limitDollars: number | null;
  breakdown?: OnDemandBreakdown;
};

export type ProgressSegment = { ratio: number; opacity: number };
