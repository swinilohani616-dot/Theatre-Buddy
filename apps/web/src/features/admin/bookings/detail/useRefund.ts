import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { adminBookingKeys, refundBooking } from '../api';

/**
 * Refunds a booking. One Idempotency-Key per dialog: retrying the same submit (after a
 * timeout or an error) reuses it, so the booking is refunded at most once; `reset` starts a
 * new attempt with a new key.
 */
export function useRefund(bookingId: string) {
  const queryClient = useQueryClient();
  const key = useRef<string | null>(null);
  const mutation = useMutation({
    mutationFn: (reason: string) => {
      key.current ??= crypto.randomUUID();
      return refundBooking(bookingId, reason, key.current);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: adminBookingKeys.detail(bookingId) });
      await queryClient.invalidateQueries({ queryKey: adminBookingKeys.all });
    },
  });
  const reset = () => {
    key.current = null;
    mutation.reset();
  };
  return { ...mutation, resetAttempt: reset };
}
