import type { NutritionFact } from "@/lib/nutrition";
import "@/styles/ui-nutrition.css";

/** "480 kcal  18 g protein  60 g carbs  14 g fat", on one line where it fits. */
export default function NutritionFacts({
  facts,
  label,
  className = "",
}: {
  facts: NutritionFact[];
  label?: string;
  className?: string;
}) {
  return (
    <p className={`pickl-nutrition ${className}`}>
      {label && <span className="pickl-nutrition-label">{label}</span>}
      {facts.map((f) => (
        <span key={f.key}>
          <strong>{f.value}</strong> {f.unit}
        </span>
      ))}
    </p>
  );
}
