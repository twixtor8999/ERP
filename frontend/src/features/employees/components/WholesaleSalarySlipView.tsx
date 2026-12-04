import React, { useState, useMemo, useEffect } from 'react';
import {
  ArrowLeft,
  Printer,
  FileText,
} from 'lucide-react';
import {
  Employee,
  SalaryRecord,
  AttendanceRecord,
  getStoredEmployees,
  getStoredAttendance,
  getStoredSalaries,
  getMonthDays,
  isSunday,
  HOLIDAYS_2026,
  numberToIndianWords,
} from '../data/mockEmployees';
import { fetchEmployees, fetchAttendance, fetchSalarySlips } from '@/lib/api/apiService';
import { toast } from 'sonner';
import { getInvoiceTemplateConfig } from '@/features/orders/utils/invoiceTemplateConfig';
import { useAuthStore } from '@/stores/auth.store';
import { hasActionPermission } from '@/lib/permissions/screenAccess';
import { EMPLOYEE_ACTION_CODES } from '@/features/roles/constants';

interface Props {
  onBack?: () => void;
  initialEmployeeId?: number;
}

function getMinutesDiff(inTime?: string, outTime?: string): number {
  if (!inTime || !outTime) return 0;
  const inP = inTime.split(':').map(Number);
  const outP = outTime.split(':').map(Number);
  const inH = inP[0] ?? 0;
  const inM = inP[1] ?? 0;
  const outH = outP[0] ?? 0;
  const outM = outP[1] ?? 0;
  return outH * 60 + outM - (inH * 60 + inM);
}

export const WholesaleSalarySlipView: React.FC<Props> = ({ onBack, initialEmployeeId }) => {
  const currentUser = useAuthStore((s) => s.user);
  const canPrintSalarySlip = hasActionPermission(currentUser, EMPLOYEE_ACTION_CODES.PRINT_SALARY_SLIP);
  const [employees, setEmployees] = useState<Employee[]>(() => getStoredEmployees());
  const [attendance, setAttendance] = useState<AttendanceRecord[]>(() => getStoredAttendance());
  const [salaries, setSalaries] = useState<SalaryRecord[]>(() => getStoredSalaries());

  // Dynamic today ISO date
  const todayIso = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${(d.getMonth() + 1).toString().padStart(2, '0')}-${d.getDate().toString().padStart(2, '0')}`;
  })();

  // Filters
  const [selectedMonth, setSelectedMonth] = useState(() => todayIso.slice(0, 7));
  const [selectedEmpId, setSelectedEmpId] = useState<number>(() => {
    if (initialEmployeeId) return initialEmployeeId;
    const list = getStoredEmployees();
    return list.length > 0 ? (list[0]?.id ?? 0) : 0;
  });

  const [fromDate, setFromDate] = useState("2026-10-01");
  const [toDate, setToDate] = useState(todayIso);

  useEffect(() => {
    let active = true;
    fetchEmployees()
      .then((list) => {
        if (!active || !Array.isArray(list) || list.length === 0) return;
        const mapped: Employee[] = list.map((e) => ({
          id: e.id as unknown as number,
          name: e.full_name,
          phone: e.phone || '',
          role: e.role || 'Staff',
          sal: Number((e as any).salary ?? (e as any).base_salary) || 0,
          join: e.joining_date || todayIso,
          st: e.status === 'inactive' ? 'inactive' : 'active',
          acno: '',
          ifsc: '',
          bank: '',
          branch: '',
        })) as unknown as Employee[];
        setEmployees(mapped);
        if (!selectedEmpId && mapped[0]) setSelectedEmpId(mapped[0].id);
      })
      .catch(() => {});

    const [yrStr, moStr] = selectedMonth.split('-');
    const lastDay = new Date(Number(yrStr) || 2026, Number(moStr) || 1, 0).getDate();
    const monthEnd = `${selectedMonth}-${String(lastDay).padStart(2, '0')}`;

    fetchAttendance(`${selectedMonth}-01`, monthEnd)
      .then((rows) => {
        if (!active || !Array.isArray(rows) || rows.length === 0) return;
        const mapped: AttendanceRecord[] = rows.map((r, idx) => ({
          id: (r.id as unknown as number) || idx + 1,
          emp: r.employee_id as unknown as number,
          date: r.date,
          inTime: r.check_in,
          outTime: r.check_out,
          ov: r.status === 'HALF_DAY' ? 'HD' : r.status === 'ABSENT' ? 'A' : r.status === 'PRESENT' ? 'P' : undefined,
        })) as unknown as AttendanceRecord[];
        setAttendance(mapped);
      })
      .catch(() => {});

    fetchSalarySlips(selectedMonth)
      .then((slips) => {
        if (!active || !Array.isArray(slips) || slips.length === 0) return;
        const mapped: SalaryRecord[] = slips.map((s, idx) => ({
          id: (s.id as unknown as number) || idx + 1,
          emp: s.employee_id as unknown as number,
          mon: s.month || selectedMonth,
          st: s.status === 'paid' || s.status === 'approved' ? 'approved' : 'pending',
          amt: Number(s.net_salary) || 0,
          pm: 'Bank Transfer',
          acct: '',
          by: 'Admin',
          date: todayIso,
        })) as unknown as SalaryRecord[];
        setSalaries(mapped);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, [selectedMonth, todayIso]);

  const selectedEmp = useMemo(
    () => employees.find((e) => e.id === selectedEmpId) || employees[0],
    [employees, selectedEmpId]
  );

  const salaryRecord = useMemo(() => {
    if (!selectedEmp) return null;
    return salaries.find(
      (s) => s.emp === selectedEmp.id && s.mon === selectedMonth && s.st === 'approved'
    );
  }, [salaries, selectedEmp, selectedMonth]);

  // Attendance metrics for the selected month
  const slipStats = useMemo(() => {
    if (!selectedEmp) return null;
    const days = getMonthDays(selectedMonth);
    let P = 0;
    let HD = 0;
    let A = 0;
    let totalMinutes = 0;

    days.forEach((d) => {
      if (d > todayIso) return;
      const isSun = isSunday(d);
      const isHol = !!HOLIDAYS_2026[d];
      const rec = attendance.find((a) => a.emp === selectedEmp.id && a.date === d);

      if (isSun || isHol) {
        return;
      }

      if (rec && rec.ov === 'P') {
        P++;
        totalMinutes += 480;
      } else if (rec && rec.inT) {
        const diff = rec.outT ? getMinutesDiff(rec.inT, rec.outT) : 480;
        P++;
        totalMinutes += diff;
      } else {
        A++;
      }
    });

    const thH = Math.floor(totalMinutes / 60);
    const thM = totalMinutes % 60;
    const totalHoursStr = `${thH}h ${String(thM).padStart(2, '0')}m`;

    const sundaysCount = days.filter((d) => isSunday(d) && d <= todayIso).length;
    const holidaysCount = days.filter((d) => HOLIDAYS_2026[d] && d <= todayIso).length;
    const dw = P + sundaysCount + holidaysCount;

    // Use employee salary or standard base for CRM/Admin staff
    const gross = selectedEmp.sal > 0 ? selectedEmp.sal : (selectedEmp.des.includes('Admin') ? 25000 : 18000);
    const dim = days.length;
    const earned = Math.round((gross * Math.max(1, dw)) / dim);
    const net = salaryRecord?.amt || earned;
    const adj = net - earned;

    return {
      dim,
      P,
      HD,
      A,
      dw,
      totalHoursStr,
      gross,
      earned,
      adj,
      net,
    };
  }, [selectedEmp, selectedMonth, attendance, salaryRecord, todayIso]);

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      {/* Top Header & Date Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#132038] text-white hover:bg-[#1c2e4f] text-sm font-semibold shadow-sm transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
          )}
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Salary Slip</h1>
        </div>

        {/* Date Filter Bar */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-lg border border-gray-200">
            <span className="text-gray-500 font-medium">From</span>
            <input
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="border-none p-0 text-xs font-semibold focus:ring-0 bg-transparent"
            />
          </div>
          <div className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-lg border border-gray-200">
            <span className="text-gray-500 font-medium">To</span>
            <input
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="border-none p-0 text-xs font-semibold focus:ring-0 bg-transparent"
            />
          </div>
          <button
            onClick={() => toast.success('Filter submitted')}
            className="px-3 py-1.5 bg-[#132038] text-white rounded-lg font-semibold hover:bg-[#1c2e4f] transition-colors"
          >
            Submit
          </button>
        </div>
      </div>

      {/* Dropdown Filters & Search */}
      <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2">
            <label className="text-xs font-bold text-slate-900">Month:</label>
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              className="px-3 py-1.5 border border-gray-200 rounded-lg text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold"
            />
          </div>

          <div className="flex items-center gap-2">
            <label className="text-xs font-bold text-slate-900">Employee:</label>
            <select
              value={selectedEmpId}
              onChange={(e) => setSelectedEmpId(Number(e.target.value))}
              className="px-3 py-1.5 border border-gray-200 rounded-lg text-sm bg-gray-50 focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold text-slate-900"
            >
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name} · {e.code}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Print / Save Button (Active when slip is ready or provisional) */}
        {selectedEmp && canPrintSalarySlip && (
          <button
            onClick={handlePrint}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#132038] text-white hover:bg-[#1c2e4f] text-xs font-semibold shadow-sm transition-colors"
          >
            <Printer className="w-4 h-4 text-amber-400" />
            <span>🖨 Print / Save PDF</span>
          </button>
        )}
      </div>

      {/* Salary Slip Content or Empty State */}
      {!selectedEmp ? (
        <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm space-y-3">
          <div className="w-16 h-16 rounded-full bg-gray-100 flex items-center justify-center mx-auto text-gray-400">
            <FileText className="w-8 h-8" />
          </div>
          <h2 className="text-lg font-bold text-slate-900">Select an Employee</h2>
          <p className="text-sm text-gray-500 max-w-md mx-auto">
            Choose an employee from the dropdown above to view the salary slip for {selectedMonth}.
          </p>
        </div>
      ) : (
        /* Formatted Realistic Wholesale Salary Slip matching reference app nxSlipHtml */
        <div className="bg-white rounded-xl border-2 border-[#0f172a] shadow-lg max-w-3xl mx-auto overflow-hidden print:m-0 print:border-none print:shadow-none">
          {/* Provisional Banner if not approved yet */}
          {!salaryRecord && (
            <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs font-medium text-amber-800 flex items-center justify-between">
              <span>ℹ️ <strong>Provisional Calculation</strong> — Computed dynamically from attendance records for {selectedMonth}. Official sign-off pending in Salary Process.</span>
              <span className="text-[10px] bg-amber-200 text-amber-900 px-2 py-0.5 rounded font-bold uppercase">Provisional</span>
            </div>
          )}
          {/* Slip Header Banner */}
          <div className="bg-[#0d1b4c] text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-2xl font-black tracking-wide text-white">
                {(() => {
                  const cfg = getInvoiceTemplateConfig();
                  return cfg.companyName || 'SIDDESHWAR ENTERPRISES';
                })()}
              </div>
              <div className="text-xs text-blue-200 mt-0.5">
                {(() => {
                  const cfg = getInvoiceTemplateConfig();
                  return cfg.address || 'Wholesale Distributors · APMC Yard, Vijayapura - 586101';
                })()}
              </div>
              <div className="text-xs text-blue-200 font-mono">
                GSTIN: {(() => {
                  const cfg = getInvoiceTemplateConfig();
                  return cfg.gstin || '29ABCDE1234F1Z5';
                })()}
              </div>
            </div>

            <div className="text-left sm:text-right">
              <div className="text-lg font-extrabold tracking-widest text-[#f5b400]">
                SALARY SLIP
              </div>
              <div className="text-xs font-medium text-blue-100 mt-0.5">
                Month: {selectedMonth}
              </div>
            </div>
          </div>

          <div className="p-6 space-y-6">
            {/* Employee Particulars Table */}
            <div className="border border-gray-200 rounded-lg overflow-hidden">
              <table className="w-full text-xs">
                <tbody className="divide-y divide-gray-200">
                  <tr>
                    <td className="py-2 px-3 bg-gray-50 font-medium text-gray-600 w-1/4">
                      Employee ID
                    </td>
                    <td className="py-2 px-3 font-mono font-bold text-slate-900 w-1/4">
                      {selectedEmp.code}
                    </td>
                    <td className="py-2 px-3 bg-gray-50 font-medium text-gray-600 w-1/4">
                      Employee Name
                    </td>
                    <td className="py-2 px-3 font-bold text-slate-900 w-1/4">
                      {selectedEmp.name}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 bg-gray-50 font-medium text-gray-600">
                      Designation
                    </td>
                    <td className="py-2 px-3 font-semibold text-gray-800">
                      {selectedEmp.des}
                    </td>
                    <td className="py-2 px-3 bg-gray-50 font-medium text-gray-600">
                      Joining Date
                    </td>
                    <td className="py-2 px-3 font-mono text-gray-800">
                      {selectedEmp.jd}
                    </td>
                  </tr>
                  <tr>
                    <td className="py-2 px-3 bg-gray-50 font-medium text-gray-600">
                      Mobile No
                    </td>
                    <td className="py-2 px-3 font-mono text-gray-800">
                      {selectedEmp.ph}
                    </td>
                    <td className="py-2 px-3 bg-gray-50 font-medium text-gray-600">
                      Bank A/C Details
                    </td>
                    <td className="py-2 px-3 text-xs text-gray-800">
                      {salaryRecord?.acct || (selectedEmp.bank ? `${selectedEmp.bank} · ${selectedEmp.acno}` : '—')}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Attendance Mini Cards Grid */}
            {slipStats && (
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs">
                <div className="p-2 border border-gray-200 rounded-lg bg-gray-50">
                  <div className="text-gray-500 text-[10px]">Days in month</div>
                  <div className="text-base font-bold text-slate-900 font-mono">
                    {slipStats.dim}
                  </div>
                </div>
                <div className="p-2 border border-emerald-200 rounded-lg bg-emerald-50/50">
                  <div className="text-emerald-700 text-[10px]">Present</div>
                  <div className="text-base font-bold text-emerald-800 font-mono">
                    {slipStats.P}
                  </div>
                </div>
                <div className="p-2 border border-amber-200 rounded-lg bg-amber-50/50">
                  <div className="text-amber-700 text-[10px]">Half Day</div>
                  <div className="text-base font-bold text-amber-800 font-mono">
                    {slipStats.HD}
                  </div>
                </div>
                <div className="p-2 border border-red-200 rounded-lg bg-red-50/50">
                  <div className="text-red-700 text-[10px]">Absent</div>
                  <div className="text-base font-bold text-red-800 font-mono">
                    {slipStats.A}
                  </div>
                </div>
                <div className="p-2 border border-blue-200 rounded-lg bg-blue-50/50">
                  <div className="text-blue-700 text-[10px]">Days working</div>
                  <div className="text-base font-bold text-slate-900 font-mono">
                    {slipStats.dw.toFixed(1)}
                  </div>
                </div>
                <div className="p-2 border border-gray-200 rounded-lg bg-gray-50">
                  <div className="text-gray-500 text-[10px]">Work hours</div>
                  <div className="text-base font-bold text-slate-900 font-mono">
                    {slipStats.totalHoursStr}
                  </div>
                </div>
              </div>
            )}

            {/* Earnings Breakdown Table */}
            {slipStats && (
              <div className="border border-gray-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-blue-50/70 border-b border-gray-200 text-gray-700">
                      <th className="py-2 px-3 text-left font-bold">Earnings Description</th>
                      <th className="py-2 px-3 text-right font-bold">Amount (₹)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200">
                    <tr>
                      <td className="py-2 px-3 text-gray-700">
                        Monthly salary (full month base)
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-medium text-gray-800">
                        ₹{slipStats.gross.toLocaleString('en-IN')}
                      </td>
                    </tr>
                    <tr>
                      <td className="py-2 px-3 text-gray-700">
                        Salary for {slipStats.dw.toFixed(1)} working days (₹
                        {slipStats.gross.toLocaleString('en-IN')} ÷ {slipStats.dim} ×{' '}
                        {slipStats.dw.toFixed(1)})
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-medium text-gray-800">
                        ₹{slipStats.earned.toLocaleString('en-IN')}
                      </td>
                    </tr>
                    {slipStats.adj !== 0 && (
                      <tr>
                        <td className="py-2 px-3 text-gray-700">
                          {slipStats.adj > 0 ? 'Incentive / Bonus' : 'Deduction'}
                          {salaryRecord?.note ? ` · ${salaryRecord.note}` : ''}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-medium text-gray-800">
                          {slipStats.adj > 0 ? '+ ' : '- '}₹
                          {Math.abs(slipStats.adj).toLocaleString('en-IN')}
                        </td>
                      </tr>
                    )}
                    <tr className="bg-[#0d1b4c] text-white">
                      <td className="py-3 px-3 font-extrabold text-sm tracking-wide">
                        NET PAY
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black text-base text-[#f5b400]">
                        ₹{slipStats.net.toLocaleString('en-IN')}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            )}

            {/* In Words & Payment Meta */}
            {slipStats && (
              <div className="space-y-2 text-xs text-gray-600 border-b pb-4">
                <div>
                  <strong className="text-slate-900">In words:</strong> Rupees{' '}
                  <span className="font-semibold text-gray-800">
                    {numberToIndianWords(slipStats.net)}
                  </span>{' '}
                  Only
                </div>
                <div className="text-[11px] text-gray-500">
                  {salaryRecord ? (
                    <>
                      Paid by: <strong className="text-gray-800">{salaryRecord.pm}</strong> ·
                      Approved by: <strong className="text-gray-800">{salaryRecord.by}</strong> on{' '}
                      <strong className="text-gray-800">{salaryRecord.date}</strong>
                      {salaryRecord.note && ` · Note: ${salaryRecord.note}`}
                    </>
                  ) : (
                    <span>Status: <strong className="text-amber-700">Provisional Calculation</strong> · Pending formal approval in Salary Process</span>
                  )}
                </div>
              </div>
            )}

            {/* Signatures */}
            <div className="flex items-center justify-between pt-6 text-xs text-gray-600">
              <div className="text-center w-44">
                <div className="border-t border-gray-400 pt-1.5 font-medium">
                  Employee signature
                </div>
              </div>
              <div className="text-center w-44">
                <div className="border-t border-gray-400 pt-1.5 font-medium">
                  Authorised signature
                </div>
              </div>
            </div>

            <div className="text-center text-[10px] text-gray-400 pt-2">
              This is a computer generated salary slip.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
