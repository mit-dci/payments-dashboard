'use client';

import { TransferInput as TransferInputType, CountryOption } from '@/types';
import { formatCurrency } from '@/utils/formatters';

interface TransferInputProps {
  input: TransferInputType;
  onChange: (input: TransferInputType) => void;
  countries: CountryOption[];
}

export default function TransferInput({
  input,
  onChange,
  countries,
}: TransferInputProps) {
  const handleFromChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onChange({ ...input, fromCountry: e.target.value });
  };

  const handleToChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    onChange({ ...input, toCountry: e.target.value });
  };

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = parseFloat(e.target.value) || 0;
    onChange({ ...input, amount: value });
  };

  const presetAmounts = [100, 500, 1000, 5000, 10000];

  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
      <h2 className="text-lg font-semibold text-slate-800 mb-4">
        Transfer Details
      </h2>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* From Country */}
        <div>
          <label
            htmlFor="fromCountry"
            className="block text-sm font-medium text-slate-600 mb-2"
          >
            From
          </label>
          <div className="relative">
            <select
              id="fromCountry"
              value={input.fromCountry}
              onChange={handleFromChange}
              className="w-full appearance-none bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 pr-10 text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
            >
              {countries.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </select>
            <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none">
              <svg
                className="w-5 h-5 text-slate-400"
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
          </div>
        </div>

        {/* To Country */}
        <div>
          <label
            htmlFor="toCountry"
            className="block text-sm font-medium text-slate-600 mb-2"
          >
            To
          </label>
          <div className="relative">
            <select
              id="toCountry"
              value={input.toCountry}
              onChange={handleToChange}
              className="w-full appearance-none bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 pr-10 text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
            >
              {countries.map((country) => (
                <option key={country.code} value={country.code}>
                  {country.name}
                </option>
              ))}
            </select>
            <div className="absolute inset-y-0 right-0 flex items-center pr-3 pointer-events-none">
              <svg
                className="w-5 h-5 text-slate-400"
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
          </div>
        </div>

        {/* Amount */}
        <div>
          <label
            htmlFor="amount"
            className="block text-sm font-medium text-slate-600 mb-2"
          >
            Amount (USD)
          </label>
          <div className="relative">
            <span className="absolute inset-y-0 left-0 flex items-center pl-4 text-slate-500 font-medium">
              $
            </span>
            <input
              type="number"
              id="amount"
              value={input.amount || ''}
              onChange={handleAmountChange}
              min={0}
              step={100}
              placeholder="1000"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-4 py-3 text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent transition-all"
            />
          </div>
        </div>
      </div>

      {/* Quick Amount Buttons */}
      <div className="mt-4">
        <p className="text-xs text-slate-500 mb-2">Quick amounts:</p>
        <div className="flex flex-wrap gap-2">
          {presetAmounts.map((amount) => (
            <button
              key={amount}
              onClick={() => onChange({ ...input, amount })}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition-all ${
                input.amount === amount
                  ? 'bg-emerald-500 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {formatCurrency(amount, 0)}
            </button>
          ))}
        </div>
      </div>

      {/* Transfer Summary */}
      <div className="mt-6 pt-4 border-t border-slate-100">
        <div className="flex items-center justify-between text-sm">
          <span className="text-slate-500">Transfer Route:</span>
          <span className="font-medium text-slate-800">
            {countries.find((c) => c.code === input.fromCountry)?.name} →{' '}
            {countries.find((c) => c.code === input.toCountry)?.name}
          </span>
        </div>
        <div className="flex items-center justify-between text-sm mt-2">
          <span className="text-slate-500">Sending Amount:</span>
          <span className="font-semibold text-emerald-600 text-lg">
            {formatCurrency(input.amount)}
          </span>
        </div>
      </div>
    </div>
  );
}
