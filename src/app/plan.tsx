import { useLocalSearchParams } from 'expo-router';

import { PlanScreen } from '@/components/plan-screen';

/** `silva://plan?todo=<uid>` / `?event=<uid>` (from a notification) open that item. */
export default function PlanTab() {
  const { todo, event } = useLocalSearchParams<{ todo?: string; event?: string }>();
  return <PlanScreen openTodo={todo} openEvent={event} />;
}
