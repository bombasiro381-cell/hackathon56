import { useQuery } from "convex/react";
import { api } from "../convex/_generated/api";

export default function App() {
  const tasks = useQuery(api.tasks.get);

  return (
    <main>
      <h1>Pro</h1>
      {tasks === undefined ? (
        <p>Loading…</p>
      ) : (
        <ul>
          {tasks.map((task) => (
            <li key={task._id}>
              {task.isCompleted ? "✅" : "⬜"} {task.text}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
