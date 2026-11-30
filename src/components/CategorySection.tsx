'use client';

import { CategoryInfo, ComputedCost } from '@/types';
import ComparisonTable from './ComparisonTable';

interface CategorySectionProps {
  category: CategoryInfo;
  results: ComputedCost[];
  amount: number;
}

export default function CategorySection({
  category,
  results,
  amount,
}: CategorySectionProps) {
  const availableCount = results.length;

  return (
    <section className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      {/* Category Header */}
      <div className="bg-gradient-to-r from-slate-50 to-white px-6 py-4 border-b border-slate-100">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-2xl">{category.icon}</span>
            <div>
              <h3 className="text-lg font-semibold text-slate-800">
                {category.name}
              </h3>
              <p className="text-sm text-slate-500">{category.description}</p>
            </div>
          </div>
          <div className="text-right">
            <span className="inline-flex items-center px-3 py-1 rounded-full text-sm font-medium bg-slate-100 text-slate-700">
              {availableCount} {availableCount === 1 ? 'method' : 'methods'}
            </span>
          </div>
        </div>
      </div>

      {/* Comparison Table */}
      <div className="p-4 lg:p-6">
        <ComparisonTable results={results} amount={amount} />
      </div>
    </section>
  );
}
