import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  ContributionDto,
  ContributionRequest,
  CreateGoalRequest,
  GoalDto,
  GoalHistoryDto,
  UpdateGoalRequest,
} from '../../../shared/schemas/goals';
import type { AppSettings } from '../../../shared/schemas/settings';
import { apiFetch } from '../../api/client';
import { newOperationId } from '../../lib/input';

export const useGoals = (includeArchived: boolean) =>
  useQuery({ queryKey: ['goals', includeArchived], queryFn: () => apiFetch<{ goals: GoalDto[] }>(`/goals${includeArchived ? '?archived=all' : ''}`) });

export const useGoalHistory = (goalId: string, enabled: boolean) =>
  useQuery({ queryKey: ['goals', goalId, 'history'], queryFn: () => apiFetch<GoalHistoryDto>(`/goals/${goalId}/history`), enabled });

export const useContributions = (periodId: string) =>
  useQuery({ queryKey: ['goals', 'periods', periodId], queryFn: () => apiFetch<{ contributions: ContributionDto[] }>(`/goals/periods/${periodId}/contributions`) });

export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => apiFetch<AppSettings>('/settings') });

/** Every goal write refreshes all views (dashboard totals, cards, history). */
function useGoalWrite<T>(request: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({ mutationFn: request, onSuccess: () => queryClient.invalidateQueries() });
}

export const useCreateGoal = () =>
  useGoalWrite(({ opId, ...body }: CreateGoalRequest & { opId: string }) => apiFetch('/goals', { method: 'POST', body, idempotencyKey: opId }));
export const useUpdateGoal = () => useGoalWrite(({ id, ...body }: UpdateGoalRequest & { id: string }) => apiFetch(`/goals/${id}`, { method: 'PATCH', body }));
export const useReorderGoals = () =>
  useGoalWrite((ids: string[]) => apiFetch('/goals/reorder', { method: 'POST', body: { ids }, idempotencyKey: newOperationId() }));
export const useArchiveGoal = () =>
  useGoalWrite(({ id, archived }: { id: string; archived: boolean }) => apiFetch(`/goals/${id}/${archived ? 'archive' : 'unarchive'}`, { method: 'POST', body: {}, idempotencyKey: newOperationId() }));
export const useContribute = () =>
  useGoalWrite(({ periodId, opId, ...body }: ContributionRequest & { periodId: string; opId: string }) =>
    apiFetch(`/goals/periods/${periodId}/contributions`, { method: 'POST', body, idempotencyKey: opId }),
  );
export const useReverseContribution = () =>
  useGoalWrite(({ id, opId }: { id: string; opId: string }) => apiFetch(`/goals/contributions/${id}/reverse`, { method: 'POST', body: {}, idempotencyKey: opId }));
export const useGoalBarColor = () =>
  useGoalWrite((mode: 'status' | 'goal') => apiFetch('/settings/goal-bar-color', { method: 'PUT', body: { mode } }));
