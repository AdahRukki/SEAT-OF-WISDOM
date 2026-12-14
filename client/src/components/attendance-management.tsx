import { formatStudentName } from "@shared/student-name";
import { validAttendancePeriod } from "@shared/attendance-total";
import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Loader2, Users, Calendar, Check, X } from "lucide-react";
import type { Class, Attendance, StudentWithDetails } from "@shared/schema";

interface AttendanceWithStudent extends Attendance {
  student: StudentWithDetails;
}

interface AttendanceManagementProps {
  selectedSchoolId?: string;
  teacherContext?: { classId: string; className: string; term: string; session: string };
  adminContext?: { classId: string; className: string; term: string; session: string };
}

const EMPTY_ATTENDANCE: Attendance[] = [];

export function AttendanceManagement({ selectedSchoolId, teacherContext, adminContext }: AttendanceManagementProps) {
  const sharedContext = teacherContext ?? adminContext;
  const [selectedClassId, setSelectedClassId] = useState<string>(sharedContext?.classId ?? "");
  const [selectedTerm, setSelectedTerm] = useState<string>(sharedContext?.term ?? "");
  const [selectedSession, setSelectedSession] = useState<string>(sharedContext?.session ?? "");
  const [legacyTotalDays, setTotalDaysForClass] = useState<number>(0);
  const [attendanceInputs, setAttendanceInputs] = useState<Record<string, { presentDays: number }>>({});
  
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // Fetch classes for the selected school
  const { data: classes = [], isLoading: classesLoading } = useQuery({
    queryKey: ["/api/admin/classes", selectedSchoolId],
    enabled: !!selectedSchoolId && !sharedContext,
  });

  // Fetch students in selected class using per-class endpoint (matches prefetch cache)
  const { data: studentsInClass = [], isLoading: studentsLoading, isError: studentsError } = useQuery<StudentWithDetails[]>({
    queryKey: teacherContext ? ['/api/teacher/students', selectedClassId] : adminContext ? [`/api/admin/students/by-class/${selectedClassId}`] : ['/api/admin/classes', selectedClassId, 'students'],
    queryFn: () => apiRequest(teacherContext ? `/api/teacher/students?classId=${encodeURIComponent(selectedClassId)}` : adminContext ? `/api/admin/students/by-class/${selectedClassId}` : `/api/admin/classes/${selectedClassId}/students`),
    enabled: !!selectedClassId,
  });

  // Fetch current academic info — use per-school term/session when a school is selected
  const { data: academicInfo } = useQuery<{ currentTerm: string | null; currentSession: string | null }>({
    queryKey: selectedSchoolId ? ["/api/current-academic-info", selectedSchoolId] : ["/api/current-academic-info"],
    queryFn: () => apiRequest(selectedSchoolId ? `/api/current-academic-info?schoolId=${selectedSchoolId}` : "/api/current-academic-info"),
    enabled: !sharedContext,
  });

  useEffect(() => {
    if (academicInfo?.currentTerm && !selectedTerm) {
      setSelectedTerm(academicInfo.currentTerm);
    }
    if (academicInfo?.currentSession && !selectedSession) {
      setSelectedSession(academicInfo.currentSession);
    }
  }, [academicInfo]);

  // Fetch existing attendance records for the class
  const { data: existingAttendance = EMPTY_ATTENDANCE, isLoading: attendanceLoading, isError: attendanceError } = useQuery({
    queryKey: ["/api/admin/attendance/class", selectedClassId, selectedTerm, selectedSession],
    queryFn: () => apiRequest(`/api/admin/attendance/class/${selectedClassId}?term=${encodeURIComponent(selectedTerm)}&session=${encodeURIComponent(selectedSession)}`),
    enabled: !!(selectedClassId && selectedTerm && selectedSession),
  });

  const { data: academyTotal, isLoading: totalLoading, isError: totalError } = useQuery<{ totalDays: number | null }>({
    queryKey: ["/api/admin/attendance/total-days", selectedTerm, selectedSession],
    queryFn: () => apiRequest(`/api/admin/attendance/total-days?term=${encodeURIComponent(selectedTerm)}&session=${encodeURIComponent(selectedSession)}`),
    enabled: validAttendancePeriod(selectedTerm, selectedSession),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const totalDaysForClass = academyTotal?.totalDays ?? (teacherContext ? 0 : legacyTotalDays);
  const totalLocked = !!teacherContext || academyTotal?.totalDays != null;

  // Record attendance mutation
  const recordAttendanceMutation = useMutation({
    mutationFn: async (attendanceData: {
      studentId: string;
      classId: string;
      term: string;
      session: string;
      totalDays: number;
      presentDays: number;
      absentDays: number;
    }) => {
      return apiRequest("/api/admin/attendance", {
        method: "POST",
        body: attendanceData,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance"] });
      queryClient.invalidateQueries({ queryKey: ["/api/admin/attendance/class", selectedClassId, selectedTerm, selectedSession] });
      toast({
        title: "Success",
        description: "Attendance recorded successfully",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to record attendance",
        variant: "destructive",
      });
    },
  });

  const handlePresentDaysChange = (studentId: string, presentDays: number) => {
    // Allow values within 0 to totalDaysForClass range
    const validPresentDays = Math.max(0, Math.min(presentDays, totalDaysForClass));
    setAttendanceInputs(prev => ({
      ...prev,
      [studentId]: { presentDays: validPresentDays }
    }));
  };

  const handleSubmitAttendance = async (studentId: string) => {
    if (!selectedClassId || !selectedTerm || !selectedSession) {
      toast({
        title: "Error",
        description: "Please select class, term, and session",
        variant: "destructive",
      });
      return;
    }

    if (totalLoading || totalError || !academyTotal || !Number.isInteger(totalDaysForClass) || totalDaysForClass <= 0 || totalDaysForClass > 200) {
      toast({
        title: "Error",
        description: teacherContext ? "The main administrator must set total school days for this term." : "Load or enter valid total school days first.",
        variant: "destructive",
      });
      return;
    }

    const attendance = attendanceInputs[studentId] ?? (getExistingAttendanceForStudent(studentId) ? { presentDays: getExistingAttendanceForStudent(studentId)!.presentDays } : undefined);
    if (!attendance) {
      toast({
        title: "Error",
        description: "Please enter attendance data for this student",
        variant: "destructive",
      });
      return;
    }

    if (!Number.isInteger(attendance.presentDays) || attendance.presentDays < 0 || attendance.presentDays > totalDaysForClass) {
      toast({ title: "Invalid attendance", description: "Present days must be between zero and total school days.", variant: "destructive" });
      return;
    }
    const absentDays = totalDaysForClass - attendance.presentDays;

    recordAttendanceMutation.mutate({
      studentId,
      classId: selectedClassId,
      term: selectedTerm,
      session: selectedSession,
      totalDays: totalDaysForClass,
      presentDays: attendance.presentDays,
      absentDays: absentDays,
    });
  };

  const getExistingAttendanceForStudent = (studentId: string): AttendanceWithStudent | undefined => {
    return (existingAttendance as AttendanceWithStudent[]).find((att: AttendanceWithStudent) => att.studentId === studentId);
  };

  // Effect to set total days from existing records or reset when class/term/session changes
  useEffect(() => {
    if (existingAttendance && (existingAttendance as AttendanceWithStudent[]).length > 0) {
      const firstRecord = (existingAttendance as AttendanceWithStudent[])[0];
      setTotalDaysForClass(firstRecord.totalDays);
    } else {
      setTotalDaysForClass(0);
    }
  }, [existingAttendance, selectedClassId, selectedTerm, selectedSession]);

  useEffect(() => { setAttendanceInputs({}); }, [selectedClassId, selectedTerm, selectedSession]);

  const calculateAttendancePercentage = (present: number, total: number): number => {
    return total > 0 ? Math.round((present / total) * 100) : 0;
  };

  const getAttendanceBadgeVariant = (percentage: number) => {
    if (percentage >= 90) return "default"; // Green
    if (percentage >= 75) return "secondary"; // Blue
    if (percentage >= 60) return "outline"; // Orange
    return "destructive"; // Red
  };

  if (!selectedSchoolId) {
    return (
      <div className="text-center py-8">
        <Users className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
        <p className="text-muted-foreground">Please select a school to manage attendance</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {!sharedContext && <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <Label>Class</Label>
          <Select value={selectedClassId} onValueChange={setSelectedClassId}>
            <SelectTrigger>
              <SelectValue placeholder="Select class" />
            </SelectTrigger>
            <SelectContent>
              {(classes as Class[]).map((cls: Class) => (
                <SelectItem key={cls.id} value={cls.id}>
                  {cls.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label>Term</Label>
          <Select value={selectedTerm} onValueChange={setSelectedTerm}>
            <SelectTrigger>
              <SelectValue placeholder="Select term" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="First Term">First Term</SelectItem>
              <SelectItem value="Second Term">Second Term</SelectItem>
              <SelectItem value="Third Term">Third Term</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div>
          <Label>Session</Label>
          <Select value={selectedSession} onValueChange={setSelectedSession}>
            <SelectTrigger>
              <SelectValue placeholder="Select session" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="2023/2024">2023/2024</SelectItem>
              <SelectItem value="2024/2025">2024/2025</SelectItem>
              <SelectItem value="2025/2026">2025/2026</SelectItem>
               {academicInfo?.currentSession && !["2023/2024", "2024/2025", "2025/2026"].includes(academicInfo.currentSession) && <SelectItem value={academicInfo.currentSession}>{academicInfo.currentSession}</SelectItem>}
            </SelectContent>
          </Select>
        </div>
      </div>}

      {selectedClassId && selectedTerm && selectedSession && (
        <div className="space-y-4">
          <div className="flex items-center gap-2">
            <Calendar className="h-5 w-5" />
            <h3 className="text-lg font-semibold">
              Attendance Management - {sharedContext?.className ?? (classes as Class[]).find((c: Class) => c.id === selectedClassId)?.name} ({selectedTerm} {selectedSession})
            </h3>
          </div>

          {studentsLoading || attendanceLoading || totalLoading ? (
            <div className="flex items-center justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin" />
              <span className="ml-2">Loading students and attendance data...</span>
            </div>
          ) : studentsError || attendanceError || totalError || !academyTotal ? (
            <p role="alert" className="text-sm text-red-600">Could not load attendance. Check your connection or contact your administrator.</p>
          ) : (studentsInClass as StudentWithDetails[]).length === 0 ? (
            <div className="text-center py-8">
              <Users className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
              <p className="text-muted-foreground">No students found in this class</p>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Total Days Input for the Class */}
              <Card className="p-4 bg-blue-50 dark:bg-blue-950 border-blue-200 dark:border-blue-800">
                <div className="flex items-center gap-2 mb-2">
                  <Calendar className="h-4 w-4 text-blue-600" />
                  <Label className="font-medium text-blue-900 dark:text-blue-100">
                    Total School Days for {selectedTerm} {selectedSession}
                  </Label>
                </div>
                <div className="flex items-center gap-4">
                  <Input
                    type="number"
                    min="1"
                    max="200"
                    readOnly={totalLocked}
                     value={totalDaysForClass || ""}
                    onChange={(e) => setTotalDaysForClass(e.target.value === "" ? 0 : parseInt(e.target.value) || 0)}
                    placeholder="Enter total days (e.g., 65)"
                    className="max-w-48"
                  />
                  <p className="text-sm text-muted-foreground">
                    {totalLocked ? "Set by the main administrator for all schools." : "Applies to this class until an academy-wide total is set."}
                  </p>
                </div>
              </Card>

              {/* Individual Student Present Days */}
              {totalDaysForClass > 0 && (
                <div className="grid gap-4">
                  <h4 className="font-medium text-lg">Student Attendance (Present Days)</h4>
                  {(studentsInClass as StudentWithDetails[]).map((student: StudentWithDetails) => {
                    const existingRecord = getExistingAttendanceForStudent(student.id);
                    const currentInput = attendanceInputs[student.id] || {
                      presentDays: existingRecord?.presentDays || 0,
                    };
                    const absentDays = Math.max(0, totalDaysForClass - currentInput.presentDays);

                    return (
                      <Card key={student.id} className="p-4">
                        <div className="flex items-center justify-between mb-4">
                          <div>
                            <h4 className="font-medium">{formatStudentName(student.user)}</h4>
                            <p className="text-sm text-muted-foreground">ID: {student.studentId}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge variant={calculateAttendancePercentage(currentInput.presentDays, totalDaysForClass) >= 75 ? "default" : "destructive"}>
                              {calculateAttendancePercentage(currentInput.presentDays, totalDaysForClass).toFixed(1)}%
                            </Badge>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-4 mb-4">
                          <div>
                            <Label htmlFor={`present-${student.id}`}>Present Days</Label>
                            <Input
                              id={`present-${student.id}`}
                              type="number"
                              min="0"
                              max={totalDaysForClass}
                              value={attendanceInputs[student.id]?.presentDays ?? existingRecord?.presentDays ?? ""}
                              onChange={(e) => handlePresentDaysChange(student.id, e.target.value === "" ? 0 : parseInt(e.target.value) || 0)}
                              placeholder="Enter present days"
                            />
                          </div>
                          <div>
                            <Label>Absent Days</Label>
                            <div className="flex items-center h-10 px-3 py-2 border border-input bg-muted rounded-md text-sm">
                              {absentDays}
                            </div>
                          </div>
                          <div>
                            <Label>Total Days</Label>
                            <div className="flex items-center h-10 px-3 py-2 border border-input bg-muted rounded-md text-sm">
                              {totalDaysForClass}
                            </div>
                          </div>
                        </div>

                        <Button 
                          onClick={() => handleSubmitAttendance(student.id)}
                          disabled={recordAttendanceMutation.isPending || totalLoading || totalError || currentInput.presentDays > totalDaysForClass}
                          className="w-full"
                        >
                          {recordAttendanceMutation.isPending ? "Saving..." : "Save Attendance"}
                        </Button>
                      </Card>
                    );
                  })}
                </div>
              )}

              {totalDaysForClass <= 0 && (
                <div className="text-center py-8">
                  <Calendar className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
                  <p className="text-muted-foreground">{teacherContext ? "Waiting for the main administrator to set total school days." : "Please enter the total school days first"}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}