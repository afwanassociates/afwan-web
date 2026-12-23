/** Every voucher's signature lines (user, 2026-12-23), the receiver's last. */
export function voucherSignatures(receiver: string): string[] {
  return ['Prepared by', 'Accounts', 'Head of Accounts', 'Managing Director', receiver]
}
