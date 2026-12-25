import { useQuery } from '@tanstack/react-query';
import { useUser } from '../auth/AuthProvider';
import { api } from './client';

interface TwoStepStatus {
  since: string | null;
  recoveryCodesLeft: number;
  compulsory: boolean;
}

/** Whether the signed-in user needs a code from their phone to sign in. */
export function useTwoStepStatus() {
  const { id } = useUser();
  return useQuery({
    queryKey: ['two-step', id],
    queryFn: () => api<TwoStepStatus>('/auth/two-step'),
  });
}
