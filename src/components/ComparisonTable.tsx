'use client';

import { useState, Fragment } from 'react';
import { ComputedCost } from '@/types';
import {
  formatCurrency,
  formatMaxLimit,
  getCostColorClass,
  getCostBgClass,
} from '@/utils/formatters';
import FeeBreakdown from './FeeBreakdown';

interface ComparisonTableProps {
  results: ComputedCost[];
  amount: number;
}

export default function ComparisonTable({
  results,
  amount,
}: ComparisonTableProps) {
  const [expandedRows, setExpandedRows] = useState<Set<string>>(new Set());

  const toggleRow = (methodId: string) => {
    const newExpanded = new Set(expandedRows);
    if (newExpanded.has(methodId)) {
      newExpanded.delete(methodId);
    } else {
      newExpanded.add(methodId);
    }
    setExpandedRows(newExpanded);
  };

  if (results.length === 0) {
    return (
      <div className="bg-slate-50 rounded-xl p-8 text-center">
        <svg
          className="w-12 h-12 mx-auto text-slate-300 mb-3"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={1.5}
            d="M9.172 16.172a4 4 0 015.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
          />
        </svg>
        <p className="text-slate-500">
          No methods available for this transfer route
        </p>
        <p className="text-sm text-slate-400 mt-1">
          Try changing the from/to countries
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden">
      {/* Desktop Table */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full">
          <thead>
            <tr className="border-b border-slate-200">
              <th className="text-left py-3 px-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Method
              </th>
              <th className="text-right py-3 px-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Total Cost
              </th>
              <th className="text-right py-3 px-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Net Received
              </th>
              <th className="text-left py-3 px-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Speed
              </th>
              <th className="text-left py-3 px-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Max Limit
              </th>
              <th className="text-left py-3 px-4 text-xs font-semibold text-slate-500 uppercase tracking-wide">
                Availability
              </th>
              <th className="w-10"></th>
            </tr>
          </thead>
          <tbody>
            {results.map((result, index) => (
              <Fragment key={result.methodId}>
                <tr
                  className={`border-b border-slate-100 hover:bg-slate-50 transition-colors cursor-pointer ${
                    index === 0 ? 'bg-emerald-50/50' : ''
                  }`}
                  onClick={() => toggleRow(result.methodId)}
                >
                  <td className="py-4 px-4">
                    <div className="flex items-center gap-2">
                      {index === 0 && (
                        <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 text-xs font-medium rounded-full">
                          Lowest
                        </span>
                      )}
                      <span className="font-medium text-slate-800">
                        {result.methodName}
                      </span>
                    </div>
                  </td>
                  <td className="py-4 px-4 text-right">
                    <div
                      className={`inline-flex flex-col items-end px-3 py-1 rounded-lg ${getCostBgClass(result.totalCost.typical, amount)}`}
                    >
                      <span
                        className={`font-bold ${getCostColorClass(result.totalCost.typical, amount)}`}
                      >
                        {formatCurrency(result.totalCost.typical)}
                      </span>
                      {result.totalCost.min !== result.totalCost.max && (
                        <span className="text-xs text-slate-500">
                          {formatCurrency(result.totalCost.min)} –{' '}
                          {formatCurrency(result.totalCost.max)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-4 px-4 text-right">
                    <div className="flex flex-col items-end">
                      <span className="font-semibold text-slate-800">
                        {formatCurrency(result.netReceived.typical)}
                      </span>
                      {result.netReceived.min !== result.netReceived.max && (
                        <span className="text-xs text-slate-500">
                          {formatCurrency(result.netReceived.min)} –{' '}
                          {formatCurrency(result.netReceived.max)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-4 px-4">
                    <span className="text-sm text-slate-700">
                      {result.speed}
                    </span>
                  </td>
                  <td className="py-4 px-4">
                    <span className="text-sm text-slate-600">
                      {formatMaxLimit(result.maxLimit)}
                    </span>
                  </td>
                  <td className="py-4 px-4">
                    <span className="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                      {result.availability}
                    </span>
                  </td>
                  <td className="py-4 px-2">
                    <button
                      className="p-1 hover:bg-slate-200 rounded transition-colors"
                      aria-label="Toggle fee breakdown"
                    >
                      <svg
                        className={`w-5 h-5 text-slate-400 transition-transform ${
                          expandedRows.has(result.methodId) ? 'rotate-180' : ''
                        }`}
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M19 9l-7 7-7-7"
                        />
                      </svg>
                    </button>
                  </td>
                </tr>
                {expandedRows.has(result.methodId) && (
                  <tr>
                    <td colSpan={7} className="p-0">
                      <FeeBreakdown
                        breakdown={result.feeBreakdown}
                        totalCost={result.totalCost}
                        fxConversionPoint={result.fxConversionPoint}
                        amount={amount}
                      />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mobile Cards */}
      <div className="lg:hidden space-y-3">
        {results.map((result, index) => (
          <div
            key={result.methodId}
            className={`bg-white rounded-xl border ${
              index === 0 ? 'border-emerald-200 ring-1 ring-emerald-100' : 'border-slate-200'
            } overflow-hidden`}
          >
            <div
              className="p-4 cursor-pointer"
              onClick={() => toggleRow(result.methodId)}
            >
              {/* Header */}
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  {index === 0 && (
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-700 text-xs font-medium rounded-full">
                      Lowest
                    </span>
                  )}
                  <span className="font-semibold text-slate-800">
                    {result.methodName}
                  </span>
                </div>
                <svg
                  className={`w-5 h-5 text-slate-400 transition-transform ${
                    expandedRows.has(result.methodId) ? 'rotate-180' : ''
                  }`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 9l-7 7-7-7"
                  />
                </svg>
              </div>

              {/* Cost & Received */}
              <div className="grid grid-cols-2 gap-4 mb-3">
                <div
                  className={`p-3 rounded-lg ${getCostBgClass(result.totalCost.typical, amount)}`}
                >
                  <p className="text-xs text-slate-500 mb-1">Total Cost</p>
                  <p
                    className={`font-bold text-lg ${getCostColorClass(result.totalCost.typical, amount)}`}
                  >
                    {formatCurrency(result.totalCost.typical)}
                  </p>
                  {result.totalCost.min !== result.totalCost.max && (
                    <p className="text-xs text-slate-500">
                      {formatCurrency(result.totalCost.min)} –{' '}
                      {formatCurrency(result.totalCost.max)}
                    </p>
                  )}
                </div>
                <div className="p-3 bg-slate-50 rounded-lg">
                  <p className="text-xs text-slate-500 mb-1">Net Received</p>
                  <p className="font-bold text-lg text-slate-800">
                    {formatCurrency(result.netReceived.typical)}
                  </p>
                  {result.netReceived.min !== result.netReceived.max && (
                    <p className="text-xs text-slate-500">
                      {formatCurrency(result.netReceived.min)} –{' '}
                      {formatCurrency(result.netReceived.max)}
                    </p>
                  )}
                </div>
              </div>

              {/* Details */}
              <div className="flex flex-wrap gap-2 text-xs">
                <span className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 rounded-full text-slate-600">
                  <svg
                    className="w-3 h-3"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                  {result.speed}
                </span>
                <span className="inline-flex items-center px-2 py-1 bg-slate-100 rounded-full text-slate-600">
                  {result.availability}
                </span>
              </div>
            </div>

            {/* Expanded Breakdown */}
            {expandedRows.has(result.methodId) && (
              <FeeBreakdown
                breakdown={result.feeBreakdown}
                totalCost={result.totalCost}
                fxConversionPoint={result.fxConversionPoint}
                amount={amount}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
