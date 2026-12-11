import { useLocalSearchParams } from 'expo-router';

import { PlanScreen } from '@/components/plan-screen';

/**
 * `silva://plan?todo=<uid>` / `?event=<uid>` (from a notification) open that
 * item; `?newTodo=<ts>&list=<name>` (the todo widget's +) opens a new todo.
 */
export default function PlanTab() {
  const { todo, event, newTodo, list } = useLocalSearchParams<{
    todo?: string;
    event?: string;
    newTodo?: string;
    list?: string;
  }>();
  return <PlanScreen openTodo={todo} openEvent={event} newTodo={newTodo} newTodoList={list} />;
}
