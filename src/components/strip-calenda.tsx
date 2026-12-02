import { useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { UpcomingInterview } from "@/app/(dashboard)/dashboard/_components/dashboard";
import { ScrollArea } from "@/components/ui/scroll-area";
import { subDays, addDays } from "date-fns";
import { Separator } from "@/components/ui/separator";

const StripCalendar: React.FC<{ interviews: UpcomingInterview[] }> = ({ interviews }) => {
    const [selectedDate, setSelectedDate] = useState(new Date());

    // Generate 14 days starting from today
    const days = Array.from({ length: 14 }, (_, i) => {
        const date = new Date();
        date.setDate(date.getDate() + i);
        return date;
    });

    const isSameDay = (d1: Date, d2: Date) =>
        d1.getDate() === d2.getDate() &&
        d1.getMonth() === d2.getMonth() &&
        d1.getFullYear() === d2.getFullYear();

    const selectedInterviews = interviews.filter(int => isSameDay(int.time, selectedDate));

    return (
        <div className="">
            <div className="flex items-center justify-between">
                <button
                    onClick={() => setSelectedDate(subDays(selectedDate, 1))}
                    className="p-1 hover:bg-brand-light rounded-md transition-colors">
                    <ChevronLeft size={16} className="text-brand-dark/30" />
                </button>
                <span
                    className="text-xs font-bold tracking-tight">{days[0].toLocaleDateString()}-{days[days.length - 1].toLocaleDateString()}</span>
                <button
                    onClick={() => setSelectedDate(addDays(selectedDate, 1))}
                    className="p-1 hover:bg-brand-light rounded-md transition-colors">
                    <ChevronRight size={16} className="text-brand-dark/30" />
                </button>
            </div>

            <ScrollArea className="w-full">
                <div className="flex gap-2 overflow-x-auto pb-4 pt-2 -mx-4 px-4">
                    {days.map((date, i) => {
                        const isSelected = isSameDay(date, selectedDate);
                        const hasInterviews = interviews.some(int => isSameDay(int.time, date));

                        return (
                            <motion.button
                                key={i}
                                whileHover={{ y: -4 }}
                                whileTap={{ scale: 0.95 }}
                                onClick={() => setSelectedDate(date)}
                                className={`flex-shrink-0 py-2  px-1 rounded-[2rem] flex flex-col items-center justify-center gap-1 transition-all duration-300 border-2 ${isSelected
                                        ? 'bg-primary text-primary-foreground border shadow-xl shadow-primary/20'
                                        : 'bg-white border-slate-100 text-slate-400 hover:border-slate-200'
                                    }`}
                            >
                                <span
                                    className={`text-[10px] font-black uppercase tracking-widest ${isSelected ? 'text-primary-foreground' : 'text-slate-400'}`}>
                                    {date.toLocaleDateString('en-US', { weekday: 'short' })}
                                </span>
                                <span className="font-black tracking-tighter">
                                    {date.getDate()}
                                </span>
                                {hasInterviews && (
                                    <div className="w-1.5 h-1.5 rounded-full bg-primary" />
                                )}
                            </motion.button>
                        );
                    })}
                </div>
                {/*<ScrollBar orientation="horizontal"/>*/}
            </ScrollArea>

            <Separator className="bg-primary/10"/>

            <AnimatePresence mode="wait">
                <motion.div
                    key={selectedDate.toISOString()}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mt-4"
                >
                    {selectedInterviews.length > 0 ? (
                        selectedInterviews.map((interview) => (
                            <Link
                                key={interview.id}
                                href={`/applications/${interview.applicationId}`}
                                className="col-span-full bg-white rounded-md flex gap-2 hover:bg-muted transition-colors"
                            >
                                <div
                                    className="flex flex-col items-center justify-center w-14 h-14 rounded-md shadow-inner flex-shrink-0 bg-primary/10">
                                    <span className="font-black">{new Date(interview.time).getDate()}</span>
                                    <span
                                        className="text-xs uppercase">{new Date(interview.time).toLocaleDateString('en-US', { weekday: 'short' })}</span>
                                </div>

                                <div className="flex-1 min-w-0">
                                    <div className="flex flex-col mb-1">
                                        <h5 className="text-sm font-bold truncate uppercase">{interview.jobTitle}</h5>
                                        <p className="text-[11px]  text-zinc-500">Interview
                                            with {interview.candidateName}</p>
                                        <span className="text-[10px] font-black text-zinc-500 uppercase tracking-wider">
                                            {new Date(interview.time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2 mt-2">
                                        <div
                                            className="px-2 py-1 bg-slate-50 rounded-lg text-[9px] font-black text-slate-400 uppercase tracking-widest">
                                            {interview.type}
                                        </div>
                                    </div>
                                </div>
                            </Link>
                        ))
                    ) : (
                        <div
                            className="col-span-full py-4 flex flex-col items-center justify-center rounded-md border-2 border-dashed border-slate-200  border-foreground/5 p-8 gap-4 bg-primary/5">
                            <div className="w-12 h-12 rounded-full flex items-center justify-center shadow-sm">
                                <Calendar size={20} className="text-primary" />
                            </div>
                            <div className="text-center">
                                <p className="text-[10px] font-bold text-foreground/30 uppercase tracking-widest mb-1">No
                                    Interviews Scheduled</p>
                                <Link href="/applications"
                                    className="text-[10px] font-bold text-primary uppercase tracking-widest hover:underline">Schedule
                                    Now
                                </Link>
                            </div>
                        </div>
                    )}
                </motion.div>
            </AnimatePresence>
        </div>
    );
};

export default StripCalendar;
