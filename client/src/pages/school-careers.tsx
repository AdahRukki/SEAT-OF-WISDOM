import { useState } from "react";
import { Link } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetTrigger, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckCircle, Menu, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import academyLogo from "@assets/academy-logo.png";

// Keep the stored branch name unchanged so the admin inbox continues to match existing applications.
const branchLabel = (name: string) => {
  const location = name.replace(/^School\s+\d+\s+/i, "").trim();
  switch (location.toLowerCase()) {
    case "ikpoto":
      return "Ikpoto Powerline";
    case "bonsaac":
      return "Bonsaac";
    case "akwuofor":
      return "Koka Axis";
    case "akwuose":
    case "akwuosoe":
      return "Along Ibusa Road";
    default:
      return location;
  }
};

const ANY_AVAILABLE_BRANCH = "Any Available Branch";
const MAX_CV_BYTES = 5 * 1024 * 1024;

const careersFormSchema = z.object({
  fullName: z.string().trim().min(2, "Full name is required").max(200),
  phone: z.string().trim().min(7, "Phone number is required").max(30),
  homeAddress: z.string().optional(),
  position: z.string().min(1, "Please select a position"),
  preferredBranch: z.string().min(1, "Please select a preferred work location"),
  highestQualification: z.string().min(1, "Please select your highest qualification"),
  confirmAccuracy: z.boolean().refine((v) => v === true, {
    message: "You must confirm that the information provided is accurate",
  }),
  website: z.string().optional(), // honeypot — must stay empty
});

type CareersFormData = z.infer<typeof careersFormSchema>;

export default function SchoolCareers() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [cvFile, setCvFile] = useState<File | null>(null);
  const { toast } = useToast();

  const { data: branches = [], isLoading: branchesLoading, isError: branchesError, refetch: refetchBranches } = useQuery<{ id: string; name: string }[]>({
    queryKey: ["/api/public/branches"],
  });

  const form = useForm<CareersFormData>({
    resolver: zodResolver(careersFormSchema),
    defaultValues: {
      fullName: "",
      phone: "",
      homeAddress: "",
      position: "",
      preferredBranch: "",
      highestQualification: "",
      confirmAccuracy: false,
      website: "",
    },
  });

  const submitMutation = useMutation({
    mutationFn: async (data: CareersFormData) => {
      const fd = new FormData();
      fd.append("fullName", data.fullName);
      fd.append("phone", data.phone);
      if (data.homeAddress) fd.append("homeAddress", data.homeAddress);
      fd.append("position", data.position);
      fd.append("preferredBranch", data.preferredBranch);
      // Keep the legacy API contract without collecting subject selections.
      fd.append("subjects", "[]");
      fd.append("highestQualification", data.highestQualification);
      fd.append("confirmAccuracy", data.confirmAccuracy ? "true" : "false");
      if (data.website) fd.append("website", data.website);
      if (cvFile) fd.append("cv", cvFile);

      const res = await fetch("/api/public/careers", { method: "POST", body: fd });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || "Failed to submit application");
      }
      return res.json();
    },
    onSuccess: () => {
      setSubmitted(true);
      window.scrollTo({ top: 0, behavior: "smooth" });
      toast({
        title: "Application Submitted!",
        description: "Thank you for applying. Only shortlisted candidates will be contacted.",
      });
      form.reset();
      setCvFile(null);
    },
    onError: (error: any) => {
      toast({
        title: "Error",
        description: error.message || "Failed to submit application. Please try again.",
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: CareersFormData) => {
    submitMutation.mutate(data);
  };

  return (
    <div className="min-h-screen bg-white dark:bg-gray-900">
      {/* Navigation */}
      <nav className="border-b bg-white/95 dark:bg-gray-900/95 backdrop-blur supports-[backdrop-filter]:bg-white/60 sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between items-center py-4">
            <Link href="/">
              <div className="flex items-center space-x-2 cursor-pointer">
                <img src={academyLogo} alt="Academy Logo" className="h-8 w-8 shrink-0 object-contain" />
                <span className="text-base sm:text-xl font-bold text-gray-900 dark:text-white">Seat of Wisdom Academy</span>
              </div>
            </Link>
            <div className="flex items-center space-x-4">
              <div className="hidden lg:flex items-center space-x-6">
                <Link href="/about" className="text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">About</Link>
                <Link href="/programs" className="text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">Programs</Link>
                <Link href="/admissions" className="text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">Admissions</Link>
                <Link href="/careers" className="text-blue-600 dark:text-blue-400 font-medium">Careers</Link>
                <Link href="/contact" className="text-gray-600 dark:text-gray-300 hover:text-blue-600 dark:hover:text-blue-400 transition-colors">Contact</Link>
                <Link href="/portal">
                  <Button variant="default" className="bg-blue-600 hover:bg-blue-700 text-white" data-testid="button-portal-login">
                    Student Portal
                  </Button>
                </Link>
              </div>

              {/* Mobile menu */}
              <Sheet open={mobileMenuOpen} onOpenChange={setMobileMenuOpen}>
                <SheetTrigger asChild>
                  <Button variant="ghost" size="icon" className="lg:hidden" data-testid="button-mobile-menu">
                    <Menu className="h-6 w-6" />
                    <span className="sr-only">Toggle menu</span>
                  </Button>
                </SheetTrigger>
                <SheetContent side="right" className="w-[min(90vw,300px)] sm:w-[400px]">
                  <SheetHeader>
                    <SheetTitle className="flex items-center space-x-2">
                      <img src={academyLogo} alt="Academy Logo" className="h-6 w-6 object-contain" />
                      <span>Seat of Wisdom Academy</span>
                    </SheetTitle>
                  </SheetHeader>
                  <div className="flex flex-col space-y-6 mt-8">
                    <Link href="/portal" onClick={() => setMobileMenuOpen(false)}>
                      <Button className="w-full bg-gradient-to-r from-blue-600 to-blue-700 hover:from-blue-700 hover:to-blue-800 text-white text-xl font-bold h-16 shadow-lg border border-blue-500" data-testid="button-mobile-portal">
                        Student Portal Login
                      </Button>
                    </Link>

                    <div className="border-t border-gray-200 dark:border-gray-700 my-2"></div>

                    <div className="flex flex-col space-y-2">
                      <Link href="/about" onClick={() => setMobileMenuOpen(false)}>
                        <Button variant="ghost" className="w-full justify-start text-lg h-12" data-testid="link-mobile-about">
                          About
                        </Button>
                      </Link>
                      <Link href="/programs" onClick={() => setMobileMenuOpen(false)}>
                        <Button variant="ghost" className="w-full justify-start text-lg h-12" data-testid="link-mobile-programs">
                          Programs
                        </Button>
                      </Link>
                      <Link href="/admissions" onClick={() => setMobileMenuOpen(false)}>
                        <Button variant="ghost" className="w-full justify-start text-lg h-12" data-testid="link-mobile-admissions">
                          Admissions
                        </Button>
                      </Link>
                      <Link href="/careers" onClick={() => setMobileMenuOpen(false)}>
                        <Button variant="ghost" className="w-full justify-start text-lg h-12 bg-blue-50 dark:bg-blue-900/20 text-blue-600 dark:text-blue-400" data-testid="link-mobile-careers">
                          Careers
                        </Button>
                      </Link>
                      <Link href="/contact" onClick={() => setMobileMenuOpen(false)}>
                        <Button variant="ghost" className="w-full justify-start text-lg h-12" data-testid="link-mobile-contact">
                          Contact
                        </Button>
                      </Link>
                    </div>
                  </div>
                </SheetContent>
              </Sheet>
            </div>
          </div>
        </div>
      </nav>

      {/* Compact recruitment introduction and application form */}
      <section className="bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-800 dark:to-gray-900 py-8 sm:py-12">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 text-center">
          <h1 className="text-3xl sm:text-4xl lg:text-5xl font-bold text-gray-900 dark:text-white mb-3" data-testid="text-careers-hero-title">
            We Are Hiring
          </h1>
          <p className="text-base sm:text-lg text-gray-700 dark:text-gray-300 max-w-2xl mx-auto" data-testid="text-careers-hero-description">
            Join our team in Asaba. We welcome qualified teachers for Nursery, Primary and Secondary school (JSS and SS).
          </p>
          <p className="mt-3 text-sm sm:text-base font-medium text-blue-800 dark:text-blue-300">Applications are open across our school branches.</p>
        </div>
      </section>

      <section className="py-6 sm:py-10 bg-gray-50 dark:bg-gray-900" id="application">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="mb-5 sm:mb-7">
            <h2 className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white mb-1" data-testid="text-application-title">
              Application Form
            </h2>
            <p className="text-sm sm:text-base text-gray-600 dark:text-gray-300" data-testid="text-application-description">
              Complete the form below. Fields marked * are required.
            </p>
          </div>

          {submitted ? (
            <Card className="p-6 sm:p-12 text-center" data-testid="card-application-success">
              <div className="mx-auto bg-green-100 dark:bg-green-900 rounded-full p-4 w-20 h-20 flex items-center justify-center mb-6">
                <CheckCircle className="h-12 w-12 text-green-600 dark:text-green-400" />
              </div>
              <h3 className="text-2xl font-bold text-gray-900 dark:text-white mb-4">Application Submitted Successfully!</h3>
              <p className="text-lg text-gray-600 dark:text-gray-300 mb-6">
                Thank you for applying to teach at Seat of Wisdom Academy. Only shortlisted candidates will be
                contacted for an interview.
              </p>
              <Button onClick={() => setSubmitted(false)} variant="outline" data-testid="button-submit-another">
                Submit Another Application
              </Button>
            </Card>
          ) : (
            <Card className="p-4 sm:p-7" data-testid="card-application-form">
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-5 sm:space-y-6">
                  {/* Honeypot field — hidden from real users */}
                  <FormField
                    control={form.control}
                    name="website"
                    render={({ field }) => (
                      <div className="absolute -left-[9999px] top-auto" aria-hidden="true">
                        <label htmlFor="website-field">Website</label>
                        <input id="website-field" type="text" tabIndex={-1} autoComplete="off" {...field} />
                      </div>
                    )}
                  />

                  {/* Personal Information */}
                  <div>
                    <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4">Personal Information</h3>
                    <div className="grid md:grid-cols-2 gap-4 sm:gap-5">
                      <FormField
                        control={form.control}
                        name="fullName"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Full Name *</FormLabel>
                            <FormControl>
                              <Input autoComplete="name" placeholder="Enter your full name" {...field} data-testid="input-full-name" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="phone"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Phone Number *</FormLabel>
                            <FormControl>
                              <Input type="tel" autoComplete="tel" placeholder="08012345678" {...field} data-testid="input-phone" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="homeAddress"
                        render={({ field }) => (
                          <FormItem className="md:col-span-2">
                            <FormLabel>Home Address</FormLabel>
                            <FormControl>
                              <Input autoComplete="street-address" placeholder="Enter your home address (optional)" {...field} data-testid="input-home-address" />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                  </div>

                  {/* Position Details */}
                  <div className="pt-5 border-t">
                    <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4">Position Details</h3>
                    <div className="grid md:grid-cols-2 gap-4 sm:gap-5">
                      <FormField
                        control={form.control}
                        name="position"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Position Applied For *</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger data-testid="select-position">
                                  <SelectValue placeholder="Select position" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="Nursery">Nursery Teacher</SelectItem>
                                <SelectItem value="Primary">Primary Teacher</SelectItem>
                                <SelectItem value="JSS">Junior Secondary Teacher (JSS)</SelectItem>
                                <SelectItem value="SS">Senior Secondary Teacher (SS)</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <FormField
                        control={form.control}
                        name="preferredBranch"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Preferred Work Location *</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger data-testid="select-preferred-branch">
                                  <SelectValue placeholder="Select work location" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                {branches.map((branch) => (
                                  <SelectItem key={branch.id} value={branch.name}>{branchLabel(branch.name)}</SelectItem>
                                ))}
                                <SelectItem value={ANY_AVAILABLE_BRANCH}>{ANY_AVAILABLE_BRANCH}</SelectItem>
                              </SelectContent>
                            </Select>
                            {branchesLoading && (
                              <p className="text-sm text-gray-600 dark:text-gray-300">Loading work locations...</p>
                            )}
                            {branchesError && branches.length === 0 && (
                              <p className="text-sm text-red-600" role="alert">
                                Unable to load individual locations. Select Any Available Branch or <button type="button" className="underline font-medium" onClick={() => void refetchBranches()}>try again</button>.
                              </p>
                            )}
                            {!branchesLoading && !branchesError && branches.length === 0 && (
                              <p className="text-sm text-gray-600 dark:text-gray-300">No individual locations are listed. You can select Any Available Branch.</p>
                            )}
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>

                  </div>

                  {/* Qualifications */}
                  <div className="pt-5 border-t">
                    <h3 className="text-xl font-semibold text-gray-900 dark:text-white mb-4">Qualifications</h3>
                    <div className="grid md:grid-cols-2 gap-4 sm:gap-5">
                      <FormField
                        control={form.control}
                        name="highestQualification"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Highest Educational Qualification *</FormLabel>
                            <Select onValueChange={field.onChange} value={field.value}>
                              <FormControl>
                                <SelectTrigger data-testid="select-highest-qualification">
                                  <SelectValue placeholder="Select qualification" />
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent>
                                <SelectItem value="NCE">NCE</SelectItem>
                                <SelectItem value="OND">OND / ND</SelectItem>
                                <SelectItem value="HND">HND</SelectItem>
                                <SelectItem value="B.Ed/B.A/B.Sc">B.Ed / B.A / B.Sc</SelectItem>
                                <SelectItem value="B.Eng/B.Tech">B.Eng / B.Tech</SelectItem>
                                <SelectItem value="PGDE">PGDE</SelectItem>
                                <SelectItem value="M.Ed">M.Ed</SelectItem>
                                <SelectItem value="M.A/M.Sc">M.A / M.Sc</SelectItem>
                                <SelectItem value="PhD">PhD</SelectItem>
                                <SelectItem value="Other">Other</SelectItem>
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      <div>
                        <label htmlFor="careers-cv" className="text-sm font-medium text-gray-900 dark:text-white block mb-1">
                          Upload CV/Resume
                        </label>
                        <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">
                          Optional. PDF, Word document or image (maximum 5 MB).
                        </p>
                        <Input
                          type="file"
                          id="careers-cv"
                          accept=".pdf,.doc,.docx,.jpg,.jpeg,.png"
                          onChange={(e) => {
                            const selected = e.target.files?.[0] || null;
                            if (selected && selected.size > MAX_CV_BYTES) {
                              e.target.value = "";
                              setCvFile(null);
                              toast({ title: "File too large", description: "Please choose a CV of 5 MB or less.", variant: "destructive" });
                              return;
                            }
                            setCvFile(selected);
                          }}
                          data-testid="input-cv-upload"
                        />
                        {cvFile && <p className="text-sm text-green-600 mt-1 break-all">Selected: {cvFile.name}</p>}
                      </div>
                    </div>
                  </div>

                  {/* Consent */}
                  <div className="pt-5 border-t">
                    <FormField
                      control={form.control}
                      name="confirmAccuracy"
                      render={({ field }) => (
                        <FormItem className="flex flex-row items-start space-x-3 space-y-0">
                          <FormControl>
                            <Checkbox
                              checked={field.value}
                              onCheckedChange={field.onChange}
                              data-testid="checkbox-confirm-accuracy"
                            />
                          </FormControl>
                          <div className="space-y-1 leading-none">
                            <FormLabel className="cursor-pointer">
                              I confirm that the information provided is accurate and true. *
                            </FormLabel>
                            <FormMessage />
                          </div>
                        </FormItem>
                      )}
                    />

                    <Button
                      type="submit"
                      size="lg"
                      className="w-full bg-blue-600 hover:bg-blue-700 text-white mt-6"
                      disabled={submitMutation.isPending}
                      data-testid="button-submit-application"
                    >
                      {submitMutation.isPending ? (
                        <>
                          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                          Submitting...
                        </>
                      ) : (
                        "Submit Application"
                      )}
                    </Button>
                  </div>
                </form>
              </Form>
            </Card>
          )}

          {/* Footer note */}
          <p className="text-center text-gray-500 dark:text-gray-400 mt-8" data-testid="text-careers-footer-note">
            Only shortlisted candidates will be contacted. For recruitment enquiries,{" "}
            <a href="https://wa.me/2348117764949" className="text-blue-600 dark:text-blue-400 font-semibold hover:underline">WhatsApp 08117764949</a>{" "}
            or email <a href="mailto:admin@seatofwisdomacademy.com" className="text-blue-600 dark:text-blue-400 hover:underline break-all">admin@seatofwisdomacademy.com</a>.
          </p>
        </div>
      </section>
    </div>
  );
}
