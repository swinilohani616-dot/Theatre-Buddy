/** Demo coupons (docs/03 §6): 10 % off capped at ₹150, and ₹100 off orders of ₹500 or more. */
export const DEMO_COUPONS = [
  {
    code: 'WELCOME10',
    description: '10% off, up to ₹150',
    discountType: 'PERCENT' as const,
    discountValue: 1000,
    maxDiscountMinor: 15000,
    usageLimitPerUser: 1,
  },
  {
    code: 'FLAT100',
    description: '₹100 off orders of ₹500 or more',
    discountType: 'FLAT' as const,
    discountValue: 10000,
    minOrderMinor: 50000,
  },
];
