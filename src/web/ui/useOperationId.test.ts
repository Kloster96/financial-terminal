// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../api/client';
import { shouldRenewOperationId, useOperationId } from './useOperationId';

describe('shouldRenewOperationId', () => {
  it('renews after an answer from the server, which is final for that request', () => {
    expect(shouldRenewOperationId(new ApiError('DATE_OUT_OF_PERIOD', 422, ''))).toBe(true);
    expect(shouldRenewOperationId(new ApiError('VALIDATION_ERROR', 400, ''))).toBe(true);
    expect(shouldRenewOperationId(new ApiError('IDEMPOTENCY_CONFLICT', 409, ''))).toBe(true);
  });

  it('keeps it when the request may not have arrived, so a retry stays safe', () => {
    expect(shouldRenewOperationId(new ApiError('NETWORK_ERROR', 0, ''))).toBe(false);
    expect(shouldRenewOperationId(new ApiError('INTERNAL_ERROR', 500, ''))).toBe(false);
    expect(shouldRenewOperationId(new Error('boom'))).toBe(false);
  });
});

describe('useOperationId', () => {
  it('a corrected resubmit after a rejection uses a new key; a network retry reuses the same one', () => {
    const { result } = renderHook(() => useOperationId());
    const first = result.current.id;
    act(() => result.current.afterError(new ApiError('NETWORK_ERROR', 0, '')));
    expect(result.current.id).toBe(first);
    act(() => result.current.afterError(new ApiError('DATE_OUT_OF_PERIOD', 422, '')));
    expect(result.current.id).not.toBe(first);
    const second = result.current.id;
    act(() => result.current.renew());
    expect(result.current.id).not.toBe(second);
  });
});
