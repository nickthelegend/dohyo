/** A page on its way: on a desk its top row is there already, so nothing around it jumps. */
import { Bar } from "./shell";
import { SkeletonRows } from "./ui";

export function Loading({ label }: { label: string }) {
  return (
    <div className="screen loading">
      <Bar />
      <div className="wrap" role="status" aria-label={label}>
        <SkeletonRows n={3} h={120} />
      </div>
    </div>
  );
}
