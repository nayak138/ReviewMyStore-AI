export interface ReviewKeywordPreset {
  category: string;
  subcategory: string;
  productService: readonly string[];
  experience: readonly string[];
}

const CATALOGUE_ROWS = `
Healthcare|Dental Clinic|Dental check-up; Teeth cleaning; Tooth filling; Root canal; Crowns; Dental implants; Tooth extraction; Braces; Clear aligners; Teeth whitening|Explanation of treatment; Comfort during the visit; Appointment availability; Clinic cleanliness; Clarity of fees; Clean & Hygienic
Healthcare|ENT Clinic|Ear check-up; Earwax removal; Hearing assessment; Tinnitus consultation; Sinus consultation; Allergy assessment; Throat examination; Voice consultation; Vertigo assessment; Nasal endoscopy|Explanation of findings; Comfort during examination; Wait time; Follow-up instructions; Clinic cleanliness; Clean & Hygienic
Healthcare|General Clinic|General consultation; Fever consultation; Blood pressure check; Diabetes follow-up; Skin concern consultation; Vaccination; Health check-up; Wound dressing; Prescription review; Referral consultation|Ease of booking; Time with clinician; Clarity of advice; Wait time; Reception support; Clean & Hygienic
Healthcare|Pharmacy and Jan Aushadhi Kendra|Generic medicines; Prescription medicines; Pain relief medicines; Diabetes medicines; Blood pressure medicines; Oral rehydration salts; First aid supplies; Thermometers; Glucose test strips; Personal care products|Stock availability; Billing accuracy; Clarity of prices; Counter wait time; Help finding products; Clean & Hygienic
Healthcare|Diagnostics and Pathology Lab|Blood sugar test; Complete blood count; Lipid profile; Thyroid test; Liver function test; Kidney function test; Urine test; Vitamin D test; ECG; Home sample collection|Sample collection experience; Report turnaround; Clarity of instructions; Hygiene; Ease of accessing reports; Clean & Hygienic
Healthcare|Physiotherapy Clinic|Initial assessment; Back pain physiotherapy; Neck mobility exercises; Sports injury rehabilitation; Post-surgery rehabilitation; Shoulder rehabilitation; Knee rehabilitation; Balance training; Posture assessment; Home exercise plan|Comfort during sessions; Clarity of exercise instructions; Scheduling flexibility; Progress discussions; Equipment cleanliness; Clean & Hygienic
Healthcare|Eye Clinic|Vision test; Eye pressure check; Dry eye consultation; Cataract consultation; Retina examination; Diabetic eye screening; Paediatric eye check; Contact lens assessment; Glaucoma screening; Spectacle prescription|Clarity of findings; Comfort during tests; Waiting time; Ease of follow-up; Explanation of options; Clean & Hygienic
Healthcare|Home Care Agency|Personal care visits; Companion care; Meal preparation; Medication reminders; Respite care; Dementia support; Overnight support; Live-in care; Hospital discharge support; Mobility assistance|Reliability of visits; Communication with family; Continuity of carers; Respect and dignity; Flexibility of scheduling; Clean & Hygienic
Healthcare|Multispecialty Hospital|Emergency care; General medicine; General surgery; Orthopaedics; Cardiology; Neurology; Paediatrics; Obstetrics and gynaecology; Diagnostic imaging; Inpatient care|Ease of admission; Clarity of treatment explanations; Coordination between departments; Ward cleanliness; Discharge instructions; Clean & Hygienic
Food and Beverage|Family Restaurant|Starters; Soups; Main course; Rice dishes; Breads; Kids' meals; Desserts; Beverages; Takeaway; Group dining|Food taste; Portion size; Service pace; Dining ambience; Table cleanliness; Clean & Hygienic
Food and Beverage|Pure Veg Restaurant|Veg thali; Paneer dishes; Dal; Veg biryani; Veg starters; Roti and naan; South Indian breakfast; Jain options; Sweets; Lassi|Flavour; Food temperature; Portion size; Wait time; Dining cleanliness; Clean & Hygienic
Food and Beverage|Cafe|Espresso; Cappuccino; Cold coffee; Tea; Smoothies; Sandwiches; Pasta; Fries; Brownies; Breakfast platters|Drink taste; Seating comfort; Noise level; Order turnaround; Staff interaction; Clean & Hygienic
Food and Beverage|Bakery and Cake Shop|Birthday cakes; Custom cakes; Cupcakes; Pastries; Cookies; Brownies; Bread; Doughnuts; Eggless cakes; Dessert boxes|Freshness; Design accuracy; Pickup timing; Packaging; Communication about custom orders; Clean & Hygienic
Food and Beverage|Takeaway and Cloud Kitchen|Meal combos; Rice bowls; Wraps; Burgers; Biryani; Snacks; Salads; Desserts; Online ordering; Home delivery|Order accuracy; Food temperature on arrival; Packaging; Delivery timing; Portion size; Clean & Hygienic
Beauty and Personal Care|Beauty Salon|Haircut; Hair colouring; Hair spa; Facial; Threading; Waxing; Manicure; Pedicure; Hair styling; Makeup|Consultation quality; Hygiene; Comfort during service; Final look; Clarity of charges; Clean & Hygienic
Beauty and Personal Care|Barbershop|Men's haircut; Skin fade; Beard trim; Beard shaping; Clean shave; Hair wash; Hair styling; Hair colouring; Kids' haircut; Head massage|Attention to detail; Tool hygiene; Wait time; Comfort in the chair; How the cut matched the request; Clean & Hygienic
Beauty and Personal Care|Nail Studio|Classic manicure; Classic pedicure; Gel polish; Gel extensions; Acrylic extensions; Nail art; French tips; Nail repair; Polish removal; Cuticle care|Colour selection; Design accuracy; Tool cleanliness; Comfort during service; Wear over time; Clean & Hygienic
Beauty and Personal Care|Spa and Massage Studio|Swedish massage; Deep tissue massage; Foot massage; Head massage; Back massage; Aromatherapy; Body scrub; Body wrap; Couples massage; Steam session|Room ambience; Privacy; Therapist communication; Comfort with pressure; Cleanliness; Clean & Hygienic
Fitness and Sports|Gym|Gym membership; Personal training; Strength training; Cardio workouts; Functional training; Group classes; Fitness assessment; Weight training; Circuit training; Stretching area|Equipment availability; Trainer support; Crowding; Changing room cleanliness; Membership clarity; Clean & Hygienic
Fitness and Sports|Yoga and Pilates Studio|Beginner yoga; Hatha yoga; Vinyasa yoga; Restorative yoga; Breathwork; Meditation sessions; Mat Pilates; Reformer Pilates; Private sessions; Group sessions|Instructor guidance; Class pace; Ease of booking; Studio atmosphere; Space and cleanliness; Clean & Hygienic
Fitness and Sports|Sports Academy|Beginner coaching; One-to-one coaching; Group coaching; Youth batches; Adult batches; Fitness drills; Skills assessment; Holiday camps; Practice sessions; Tournament preparation|Coach feedback; Practice facilities; Batch size; Session punctuality; Safety and supervision; Clean & Hygienic
Retail|Shoe Store|Running shoes; Walking shoes; Sneakers; Formal shoes; School shoes; Sandals; Slippers; Heels; Kids' shoes; Shoe care products|Size availability; Fit and comfort; Help with sizing; Range of styles; Exchange experience
Retail|Mobile and Electronics Store|Smartphones; Tablets; Smartwatches; Earbuds; Phone cases; Screen protectors; Chargers; Power banks; Trade-ins; Device setup|Product availability; Help comparing models; Price clarity; Billing experience; Warranty explanation
Retail|Grocery and Supermarket|Fresh vegetables; Fruits; Dairy products; Rice and grains; Pulses; Packaged snacks; Beverages; Frozen foods; Cleaning supplies; Personal care products|Freshness; Stock availability; Checkout wait; Store organisation; Price labelling
Retail|Clothing Boutique|Sarees; Kurtas; Salwar suits; Lehengas; Ethnic sets; Western wear; Shirts; Trousers; Accessories; Alterations|Fit; Fabric feel; Selection; Fitting room experience; Alteration turnaround
Retail|Jewellery Store|Rings; Earrings; Necklaces; Chains; Bangles; Bracelets; Anklets; Pendants; Bridal sets; Jewellery resizing|Design variety; Explanation of materials; Price breakdown; Try-on experience; Packaging
Retail|Furniture and Home Furnishings|Sofas; Dining sets; Beds; Mattresses; Wardrobes; Study desks; Office chairs; TV units; Curtains; Delivery and installation|Product finish; Showroom selection; Delivery coordination; Installation experience; After-sales support
Automotive|Car Dealership|New car sales; Used car sales; Test drives; Variant comparison; Vehicle exchange; Finance assistance; Insurance assistance; Accessories; Registration assistance; Vehicle handover|Product explanation; Price transparency; Test drive experience; Paperwork turnaround; Delivery coordination
Automotive|Two-Wheeler Dealership|Scooters; Motorcycles; Electric scooters; Test rides; Vehicle exchange; Finance assistance; Insurance assistance; Registration assistance; Riding accessories; Vehicle handover|Model availability; Sales guidance; Test ride experience; Clarity of on-road price; Delivery timing
Automotive|Vehicle Service and Repair|Periodic service; Oil change; Brake service; Battery replacement; Tyre replacement; Wheel alignment; Air conditioning repair; Engine diagnostics; Clutch repair; Electrical repairs|Accuracy of estimate; Explanation of repairs; Turnaround time; Communication during service; Vehicle condition at pickup
Automotive|Car Wash and Detailing|Exterior wash; Interior vacuuming; Seat shampoo; Dashboard cleaning; Glass cleaning; Waxing; Paint polishing; Ceramic coating; Headlight restoration; Odour removal|Finish quality; Attention to corners; Turnaround time; Handling of the vehicle; Clarity of packages
Home and Property Services|Marble and Floor Care|Marble polishing; Granite polishing; Terrazzo polishing; Tile cleaning; Grout cleaning; Stone sealing; Floor buffing; Scratch removal; Stain treatment; Floor restoration|Evenness of finish; Care around furniture; Dust control; Arrival timing; Cleanup after work
Home and Property Services|Cleaning and Pressure Washing|Home deep cleaning; Bathroom cleaning; Kitchen degreasing; Sofa cleaning; Carpet cleaning; Window cleaning; Driveway pressure washing; Patio cleaning; Office cleaning; Move-out cleaning|Thoroughness; Arrival timing; Care with surfaces; Clarity of scope; Cleanup after work
Home and Property Services|Plumbing and Electrical|Leak detection; Tap replacement; Drain clearing; Toilet repair; Water heater service; Pump repair; Socket replacement; Light fitting; Wiring repair; Circuit breaker replacement|Response time; Problem explanation; Clarity of quote; Quality of workmanship; Cleanup after work
Home and Property Services|AC and Appliance Repair|AC installation; AC servicing; AC gas refill; AC leak repair; Refrigerator repair; Washing machine repair; Microwave repair; Water purifier servicing; Dishwasher repair; Spare part replacement|Appointment punctuality; Clarity of diagnosis; Parts availability; Repair turnaround; Warranty explanation
Home and Property Services|Pest Control|Cockroach treatment; Termite treatment; Bed bug treatment; Ant control; Rodent control; Mosquito treatment; Fly control; Wasp nest removal; Pre-construction termite treatment; Property inspection|Explanation of precautions; Punctuality; Care with belongings; Follow-up communication; Clarity of pricing
Home and Property Services|Interior Design and Renovation|Space planning; Modular kitchen; Wardrobe design; False ceiling; Lighting design; Painting; Flooring installation; Bathroom remodelling; Custom cabinetry; Turnkey renovation|Design communication; Material choices; Budget transparency; Timeline updates; Quality of finishing
Hospitality and Travel|Hotel and Guesthouse|Standard rooms; Deluxe rooms; Family rooms; Breakfast; Room service; Housekeeping; Wi-Fi; Parking; Early check-in; Meeting rooms|Room cleanliness; Check-in experience; Sleep comfort; Staff responsiveness; Value for money; Clean & Hygienic
Hospitality and Travel|Resort and Homestay|Cottage stay; Family accommodation; Meals; Swimming pool; Garden seating; Outdoor activities; Local tours; Airport transfer; Parking; Bonfire arrangements|Property ambience; Room comfort; Host communication; Food experience; Accuracy of listing; Clean & Hygienic
Hospitality and Travel|Travel Agency and Tour Operator|Flight booking; Hotel booking; Holiday packages; Custom itineraries; Group tours; City tours; Airport transfers; Car rental; Visa assistance; Travel insurance assistance|Itinerary clarity; Responsiveness; Pricing transparency; Coordination during the trip; Handling of changes; Clean & Hygienic
Education and Training|Tuition and Coaching Centre|Maths tuition; Science tuition; English tuition; Board exam preparation; Entrance exam preparation; One-to-one tuition; Group tuition; Mock tests; Doubt-clearing sessions; Study materials|Teaching clarity; Pace of lessons; Quality of feedback; Batch size; Timetable convenience
Education and Training|Preschool and Daycare|Playgroup; Nursery; Kindergarten; Full-day care; Half-day care; Story time; Art activities; Outdoor play; Early numeracy; Parent updates|Caregiver communication; Drop-off experience; Cleanliness; Safety and supervision; Classroom environment; Clean & Hygienic
Education and Training|Skills and Language Institute|Spoken English; Business communication; IELTS preparation; Computer basics; Office software training; Coding classes; Digital marketing training; Interview preparation; Certifications; Weekend classes|Practical exercises; Instructor support; Course structure; Class scheduling; Quality of feedback
Professional and Event Services|Accounting and Tax Services|Bookkeeping; GST registration; GST return filing; Income tax return filing; TDS return filing; Payroll support; Financial statements; Audit support; Tax consultation; Business registration assistance|Communication; Document handling; Clarity of advice; Turnaround time; Fee transparency
Professional and Event Services|Photography and Videography|Wedding photography; Pre-wedding shoot; Event photography; Portrait sessions; Product photography; Corporate headshots; Videography; Drone coverage; Album design; Photo editing|Direction during the shoot; Punctuality; Editing style; Communication; Delivery timeline
Professional and Event Services|Event Venue and Catering|Banquet hall; Outdoor venue; Wedding packages; Birthday packages; Corporate events; Buffet catering; Live food counters; Stage setup; Decor coordination; Sound and lighting|Venue cleanliness; Food quality; Coordination; Guest seating; Clarity of package inclusions
Professional and Event Services|Printing and Signage|Business cards; Flyers; Brochures; Posters; Vinyl banners; Stickers; QR standees; Shop signage; Menu printing; Large-format printing|Print finish; Colour accuracy; Proofing experience; Order turnaround; Packaging
Pet Care|Veterinary Clinic|Health check-up; Vaccination; Deworming; Skin consultation; Dental check-up; Nutrition consultation; Blood tests; Microchipping; Wound care; Spay and neuter consultation|Handling of pets; Explanation of care; Clinic hygiene; Wait time; Follow-up guidance; Clean & Hygienic
Pet Care|Pet Grooming and Boarding|Bath and blow-dry; Coat trimming; Deshedding; Nail trimming; Ear cleaning; Paw care; Overnight boarding; Daycare; Feeding routines; Pet pickup and drop-off|Handling of pets; Cleanliness; Updates during the stay; Booking experience; Clarity of charges; Clean & Hygienic
`.trim();

function splitKeywords(value: string): string[] {
  return value.split(";").map((keyword) => keyword.trim()).filter(Boolean);
}

export const REVIEW_KEYWORD_PRESETS: readonly ReviewKeywordPreset[] = CATALOGUE_ROWS.split("\n").map((row) => {
  const [category, subcategory, productService, experience] = row.split("|");
  if (!category || !subcategory || !productService || !experience) {
    throw new Error("Invalid review keyword preset catalogue row.");
  }
  return {
    category,
    subcategory,
    productService: splitKeywords(productService),
    experience: splitKeywords(experience),
  };
});

export const REVIEW_STANDARD_CATEGORIES = [
  ...new Set(REVIEW_KEYWORD_PRESETS.map((preset) => preset.category)),
] as const;

export const REVIEW_CATEGORY_OPTIONS = [...REVIEW_STANDARD_CATEGORIES, "Other"] as const;

export const REVIEW_KEYWORD_CATALOG_COUNTS = Object.freeze({
  standardCategories: REVIEW_STANDARD_CATEGORIES.length,
  subcategories: REVIEW_KEYWORD_PRESETS.length,
  productServiceKeywords: REVIEW_KEYWORD_PRESETS.reduce((count, preset) => count + preset.productService.length, 0),
  experienceKeywords: REVIEW_KEYWORD_PRESETS.reduce((count, preset) => count + preset.experience.length, 0),
  totalKeywords: REVIEW_KEYWORD_PRESETS.reduce(
    (count, preset) => count + preset.productService.length + preset.experience.length,
    0,
  ),
});

export function getReviewSubcategories(category: string): readonly string[] {
  return REVIEW_KEYWORD_PRESETS
    .filter((preset) => preset.category === category)
    .map((preset) => preset.subcategory);
}

export function getReviewKeywordPreset(category: string, subcategory: string): ReviewKeywordPreset | undefined {
  return REVIEW_KEYWORD_PRESETS.find(
    (preset) => preset.category === category && preset.subcategory === subcategory,
  );
}

export type ReviewKeywordSelectionError =
  | "CATEGORY_REQUIRED"
  | "CATEGORY_INVALID"
  | "SUBCATEGORY_REQUIRED"
  | "SUBCATEGORY_INVALID"
  | "KEYWORDS_REQUIRED"
  | "KEYWORDS_INVALID"
  | "OTHER_KEYWORDS_NOT_ALLOWED"
  | "KEYWORD_NOT_IN_PRESET"
  | "DUPLICATE_KEYWORD";

export interface ValidatedReviewKeywordSelection {
  category: string;
  subcategory: string | null;
  productKeywords: string[];
  experienceKeywords: string[];
  needsKeywords: boolean;
}

export type ReviewKeywordSelectionResult =
  | { valid: true; value: ValidatedReviewKeywordSelection }
  | { valid: false; error: ReviewKeywordSelectionError };

export function validateReviewKeywordSelection(input: {
  category: unknown;
  subcategory: unknown;
  productKeywords: unknown;
  experienceKeywords: unknown;
}): ReviewKeywordSelectionResult {
  if (typeof input.category !== "string" || !input.category.trim()) {
    return { valid: false, error: "CATEGORY_REQUIRED" };
  }
  const category = input.category.trim();
  if (!REVIEW_CATEGORY_OPTIONS.includes(category as (typeof REVIEW_CATEGORY_OPTIONS)[number])) {
    return { valid: false, error: "CATEGORY_INVALID" };
  }
  if (!Array.isArray(input.productKeywords) || !Array.isArray(input.experienceKeywords) ||
      !input.productKeywords.every((item) => typeof item === "string") ||
      !input.experienceKeywords.every((item) => typeof item === "string")) {
    return { valid: false, error: "KEYWORDS_REQUIRED" };
  }

  const productKeywords = input.productKeywords.map((keyword) => keyword.trim());
  const experienceKeywords = input.experienceKeywords.map((keyword) => keyword.trim());
  if ([...productKeywords, ...experienceKeywords].some((keyword) => !keyword || keyword.length > 80)) {
    return { valid: false, error: "KEYWORDS_INVALID" };
  }
  const normalized = [...productKeywords, ...experienceKeywords].map((keyword) => keyword.toLocaleLowerCase("en"));
  if (new Set(normalized).size !== normalized.length) {
    return { valid: false, error: "DUPLICATE_KEYWORD" };
  }

  if (category === "Other") {
    if (typeof input.subcategory === "string" && input.subcategory.trim()) {
      return { valid: false, error: "SUBCATEGORY_INVALID" };
    }
    if (productKeywords.length || experienceKeywords.length) {
      return { valid: false, error: "OTHER_KEYWORDS_NOT_ALLOWED" };
    }
    return {
      valid: true,
      value: { category, subcategory: null, productKeywords: [], experienceKeywords: [], needsKeywords: true },
    };
  }

  if (typeof input.subcategory !== "string" || !input.subcategory.trim()) {
    return { valid: false, error: "SUBCATEGORY_REQUIRED" };
  }
  const subcategory = input.subcategory.trim();
  const preset = getReviewKeywordPreset(category, subcategory);
  if (!preset) return { valid: false, error: "SUBCATEGORY_INVALID" };
  if (productKeywords.some((keyword) => !preset.productService.includes(keyword)) ||
      experienceKeywords.some((keyword) => !preset.experience.includes(keyword))) {
    return { valid: false, error: "KEYWORD_NOT_IN_PRESET" };
  }

  return {
    valid: true,
    value: {
      category,
      subcategory,
      productKeywords,
      experienceKeywords,
      needsKeywords: productKeywords.length === 0 || experienceKeywords.length === 0,
    },
  };
}

export function businessNeedsKeywords(
  category: string | null | undefined,
  keywords: readonly { category: string }[],
): boolean {
  if (!category) return false;
  return !keywords.some((keyword) => keyword.category === "PRODUCT_SERVICE") ||
    !keywords.some((keyword) => keyword.category === "EXPERIENCE");
}
