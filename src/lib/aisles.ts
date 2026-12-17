import { foodKey } from "@/lib/ingredientParse";

/**
 * Supermarket aisles for the combined shopping list.
 *
 * A fixed list, in roughly the order a shop is walked: fresh things at the
 * door, chilled and frozen towards the back, the cupboard aisles, then the
 * non-food. It is fixed rather than per household because a list of aisles
 * nobody has to set up is worth more than one that matches one shop exactly —
 * the household corrects *which aisle a food is in* (src/lib/aisleCorrections.ts),
 * not what the aisles are.
 *
 * Ids, not labels, are what is stored, so a label can be reworded without
 * touching anyone's corrections.
 *
 * The guess is a dictionary of common foods, British and American names both
 * (courgette and zucchini, coriander and cilantro, mince and ground beef),
 * matched on the food key from src/lib/ingredientParse.ts so plurals, case and
 * "finely chopped" never matter. Wrong guesses cost one "Move to aisle…".
 *
 * Pure and dependency-free apart from the parser, so the browser runs it.
 */

export const AISLES = [
  { id: "produce", label: "Fruit & veg" },
  { id: "bakery", label: "Bakery" },
  { id: "meat-fish", label: "Meat & fish" },
  { id: "dairy-eggs", label: "Dairy & eggs" },
  { id: "chilled", label: "Chilled" },
  { id: "frozen", label: "Frozen" },
  { id: "tins-jars", label: "Tins & jars" },
  { id: "grains", label: "Pasta, rice & grains" },
  { id: "baking", label: "Baking" },
  { id: "spices", label: "Herbs & spices" },
  { id: "condiments", label: "Oils, sauces & condiments" },
  { id: "drinks", label: "Drinks" },
  { id: "snacks", label: "Snacks" },
  { id: "household", label: "Household" },
  { id: "other", label: "Other" },
] as const;

export type AisleId = (typeof AISLES)[number]["id"];

const AISLE_IDS = new Set<string>(AISLES.map((a) => a.id));
const AISLE_ORDER = new Map<string, number>(AISLES.map((a, i) => [a.id, i]));

export function isAisleId(value: unknown): value is AisleId {
  return typeof value === "string" && AISLE_IDS.has(value);
}

export function aisleLabel(id: AisleId): string {
  return AISLES.find((a) => a.id === id)?.label ?? "Other";
}

/** Position in the store walk, for sorting groups. */
export function aisleOrder(id: AisleId): number {
  return AISLE_ORDER.get(id) ?? AISLES.length;
}

/**
 * The built-in dictionary, by aisle. Entries go through foodKey when the map
 * is built, so they are written the way a person would ("Brussels sprouts",
 * "extra virgin olive oil") and still match whatever a recipe says.
 *
 * Where a word means different things — "pepper" the spice and "red pepper"
 * the vegetable, "coriander" the leaf and "ground coriander" the spice — the
 * longer entry is listed explicitly, since the longest match wins.
 */
const DICTIONARY: Record<AisleId, string> = {
  produce: `
    onion, red onion, white onion, yellow onion, brown onion, spring onion, scallion, green onion,
    shallot, banana shallot, garlic, garlic clove, garlic bulb, ginger, root ginger, leek, carrot,
    potato, sweet potato, new potato, baby potato, maris piper, russet potato, yukon gold, parsnip,
    swede, rutabaga, turnip, beetroot, beet, celery, celery stick, celeriac, fennel, fennel bulb,
    courgette, zucchini, aubergine, eggplant, butternut squash, squash, pumpkin, cucumber,
    tomato, cherry tomato, plum tomato, vine tomato, beef tomato, beefsteak tomato, lettuce,
    iceberg lettuce, romaine, romaine lettuce, little gem, cos lettuce, rocket, arugula, salad leaf,
    mixed leaf, spinach, baby spinach, kale, cavolo nero, cabbage, red cabbage, savoy cabbage,
    white cabbage, pak choi, bok choy, chard, swiss chard, broccoli, tenderstem broccoli,
    broccolini, cauliflower, brussels sprout, asparagus, green bean, french bean, runner bean,
    string bean, fine bean, mangetout, snow pea, sugar snap pea, sugar snap, edamame, pea shoot,
    corn on the cob, corn, mushroom, chestnut mushroom, button mushroom, portobello mushroom,
    portabella mushroom, shiitake mushroom, oyster mushroom, wild mushroom, red pepper, green pepper,
    yellow pepper, orange pepper, bell pepper, sweet pepper, romano pepper, capsicum, chilli, chili,
    chile, red chilli, green chilli, red chili, green chili, jalapeno, birds eye chilli, scotch bonnet,
    habanero, poblano, avocado, lemon, lime, orange, blood orange, clementine, satsuma, mandarin,
    tangerine, grapefruit, apple, bramley apple, cooking apple, granny smith, pear, banana, grape,
    strawberry, raspberry, blueberry, blackberry, cherry, plum, peach, nectarine, apricot, mango,
    pineapple, melon, watermelon, cantaloupe, kiwi, kiwi fruit, pomegranate, fig, rhubarb,
    passion fruit, papaya, radish, watercress, beansprout, bean sprout, okra, artichoke, lemongrass,
    lemon juice, lime juice, lemon zest, lime zest, orange zest, parsley, flat leaf parsley,
    curly parsley, italian parsley, coriander, cilantro, coriander leaf, basil, thai basil, mint,
    dill, chive, thyme, rosemary, sage, tarragon, chervil, marjoram, curry leaf, microgreen,
    horseradish root, salad, coleslaw mix, stir fry vegetable, vegetable
  `,
  bakery: `
    bread, white bread, wholemeal bread, whole wheat bread, brown bread, granary bread, rye bread,
    sourdough, sourdough bread, baguette, french bread, ciabatta, focaccia, bread roll, roll, bun,
    burger bun, brioche, brioche bun, hot dog bun, hamburger bun, pitta, pitta bread, pita,
    pita bread, naan, naan bread, flatbread, wrap, tortilla wrap, tortilla, flour tortilla,
    corn tortilla, bagel, croissant, english muffin, crumpet, garlic bread, pizza base, pizza dough,
    sliced bread, loaf, tea cake, scone
  `,
  "meat-fish": `
    chicken, chicken breast, chicken thigh, chicken drumstick, chicken leg, chicken wing,
    chicken fillet, chicken mince, ground chicken, turkey, turkey breast, turkey mince, ground turkey,
    beef, beef mince, minced beef, mince, ground beef, steak, sirloin, sirloin steak, rump steak,
    ribeye, ribeye steak, rib eye steak, fillet steak, flank steak, skirt steak, braising steak,
    stewing steak, stewing beef, beef brisket, brisket, short rib, beef short rib, oxtail,
    pork, pork mince, minced pork, ground pork, pork chop, pork loin, pork shoulder, pork belly,
    pork tenderloin, pork fillet, pork rib, rib, spare rib, gammon, gammon steak, ham, ham hock,
    lamb, lamb mince, minced lamb, ground lamb, lamb chop, lamb shoulder, leg of lamb, lamb shank,
    lamb neck, rack of lamb, bacon, streaky bacon, back bacon, smoked bacon, bacon rasher, lardon,
    pancetta, chorizo, sausage, pork sausage, italian sausage, cocktail sausage, hot dog, frankfurter,
    salami, pepperoni, prosciutto, parma ham, serrano ham, duck, duck breast, duck leg, venison,
    rabbit, liver, chicken liver, salmon, salmon fillet, smoked salmon, cod, cod fillet, haddock,
    smoked haddock, hake, pollock, sea bass, sea bream, trout, mackerel, smoked mackerel, tuna steak,
    swordfish, monkfish, plaice, sole, halibut, tilapia, prawn, king prawn, tiger prawn, shrimp,
    scallop, mussel, clam, squid, calamari, octopus, crab, crab meat, lobster, fish, white fish,
    fish fillet, seafood, seafood mix
  `,
  "dairy-eggs": `
    milk, semi skimmed milk, skimmed milk, skim milk, full fat milk, 2% milk, oat milk, almond milk,
    soy milk, soya milk, coconut drink, butter, unsalted butter, salted butter, spreadable butter,
    margarine, egg, free range egg, egg white, egg yolk, duck egg, cheese, cheddar, cheddar cheese,
    mature cheddar, sharp cheddar, parmesan, parmesan cheese, parmigiano reggiano, grana padano,
    pecorino, pecorino romano, mozzarella, buffalo mozzarella, burrata, feta, feta cheese, halloumi,
    goats cheese, goat cheese, ricotta, mascarpone, cream cheese, cottage cheese, gruyere, emmental,
    swiss cheese, brie, camembert, stilton, blue cheese, gorgonzola, red leicester, monterey jack,
    jack cheese, colby, provolone, manchego, paneer, quark, yoghurt, yogurt, greek yoghurt,
    greek yogurt, greek style yoghurt, natural yoghurt, plain yoghurt, plain yogurt, double cream,
    single cream, heavy cream, heavy whipping cream, whipping cream, light cream, half and half,
    clotted cream, sour cream, soured cream, creme fraiche, buttermilk, cream, ghee, kefir
  `,
  chilled: `
    tofu, firm tofu, silken tofu, tempeh, hummus, houmous, guacamole, tzatziki, coleslaw,
    puff pastry, shortcrust pastry, filo pastry, filo, phyllo, phyllo dough, pie crust, pastry,
    ready rolled pastry, gnocchi, ravioli, tortellini, pizza, quiche, falafel, dip, deli ham,
    ready meal, custard, rice pudding
  `,
  frozen: `
    pea, garden pea, petit pois, frozen pea, frozen spinach, frozen sweetcorn, frozen berry,
    frozen fruit, frozen vegetable, frozen prawn, ice cream, ice, ice cube, sorbet, frozen yoghurt,
    oven chip, french fry, fries, hash brown, fish finger, fish stick, frozen pizza, chicken nugget,
    frozen pastry, frozen mango, frozen edamame, waffle
  `,
  "tins-jars": `
    tinned tomato, canned tomato, passata, tomato puree, tomato paste,
    sun dried tomato, sundried tomato, crushed tomato, tomato sauce, coconut milk, light coconut milk,
    coconut cream, chickpea, garbanzo bean, garbanzo, kidney bean, red kidney bean, black bean,
    cannellini bean, butter bean, lima bean, borlotti bean, haricot bean, navy bean, baked bean,
    pinto bean, refried bean, mixed bean, tuna, tinned tuna, canned tuna, sweetcorn, corn kernel,
    olive, black olive, green olive, kalamata olive, caper, gherkin, pickle, dill pickle, cornichon,
    jalapeno slice, pickled jalapeno, pickled onion, sauerkraut, kimchi, stock, stock cube, stock pot,
    chicken stock, beef stock, vegetable stock, fish stock, chicken broth, beef broth,
    vegetable broth, broth, bouillon, bouillon cube, gravy, gravy granule, pesto, green pesto,
    red pesto, jam, strawberry jam, raspberry jam, marmalade, peanut butter, almond butter,
    nutella, chocolate spread, lemon curd, anchovy, anchovy fillet, sardine,
    artichoke heart, roasted red pepper, roasted pepper, water chestnut, bamboo shoot,
    condensed milk, sweetened condensed milk, evaporated milk, lentil soup, soup,
    pineapple chunk, fruit cocktail, peach slice, apple sauce, applesauce, cranberry sauce
  `,
  grains: `
    pasta, dried pasta, spaghetti, penne, fusilli, linguine, tagliatelle, rigatoni, macaroni,
    lasagne, lasagne sheet, lasagna, lasagna noodle, orzo, farfalle, conchiglie, pappardelle,
    fettuccine, bucatini, orecchiette, angel hair, vermicelli, noodle, egg noodle, rice noodle,
    udon, udon noodle, soba, soba noodle, ramen, ramen noodle, glass noodle, rice, white rice,
    basmati, basmati rice, long grain rice, jasmine rice, arborio rice, risotto rice, carnaroli,
    brown rice, wild rice, sushi rice, paella rice, pudding rice, microwave rice, couscous,
    giant couscous, pearl couscous, bulgur, bulgur wheat, bulghur, freekeh, quinoa, pearl barley,
    barley, farro, spelt, oat, rolled oat, porridge oat, oatmeal, steel cut oat, polenta, cornmeal,
    grits, semolina, lentil, red lentil, green lentil, brown lentil, puy lentil, beluga lentil,
    split pea, yellow split pea, dried chickpea, cereal, breakfast cereal, cornflake, granola,
    muesli, weetabix, bran flake
  `,
  baking: `
    flour, plain flour, all purpose flour, self raising flour, self rising flour, bread flour,
    strong white flour, strong flour, wholemeal flour, whole wheat flour, spelt flour, rye flour,
    00 flour, cornflour, cornstarch, corn starch, potato starch, arrowroot, sugar, caster sugar,
    superfine sugar, granulated sugar, white sugar, brown sugar, light brown sugar, dark brown sugar,
    soft brown sugar, muscovado sugar, light muscovado sugar, dark muscovado sugar, demerara sugar,
    icing sugar, powdered sugar, confectioners sugar, golden caster sugar, golden syrup,
    corn syrup, treacle, black treacle, molasses, agave, agave syrup, baking powder, baking soda,
    bicarbonate of soda, bicarb, cream of tartar, yeast, dried yeast, fast action yeast,
    instant yeast, active dry yeast, vanilla extract, vanilla essence, vanilla pod, vanilla bean,
    vanilla bean paste, almond extract, cocoa, cocoa powder, cacao powder, chocolate,
    dark chocolate, milk chocolate, white chocolate, chocolate chip, chocolate chunk,
    ground almond, almond flour, almond meal, flaked almond, sliced almond, almond, walnut, pecan,
    hazelnut, cashew, cashew nut, peanut, pine nut, pistachio, macadamia, brazil nut, mixed nut,
    desiccated coconut, shredded coconut, coconut flake, raisin, sultana, currant, dried cranberry,
    dried apricot, dried fruit, mixed fruit, mixed peel, date, medjool date, prune, glace cherry,
    candied peel, gelatine, gelatin, food colouring, food coloring, sprinkle, hundreds and thousands,
    marshmallow, breadcrumb, dried breadcrumb, panko, panko breadcrumb, custard powder, chia seed,
    flaxseed, linseed, sunflower seed, pumpkin seed, mixed seed, poppy seed, oat bran, wheat germ,
    suet, cake mix, brownie mix, ready to roll icing, fondant, marzipan
  `,
  spices: `
    salt, sea salt, table salt, kosher salt, flaky salt, flaky sea salt, sea salt flake, rock salt,
    pink salt, celery salt, garlic salt, pepper, black pepper, cracked black pepper, white pepper,
    peppercorn, black peppercorn, pink peppercorn, sichuan peppercorn, szechuan peppercorn,
    salt and pepper, salt and black pepper, cumin, ground cumin, cumin seed, coriander seed,
    ground coriander, paprika, smoked paprika, sweet paprika, hot paprika, chilli powder,
    chili powder, ancho chili powder, chipotle powder, chipotle chili powder, cayenne,
    cayenne pepper, chilli flake, chili flake, dried chilli flake, red chilli flake,
    red pepper flake, crushed chilli, turmeric, ground turmeric, garam masala, curry powder,
    madras curry powder, cinnamon, ground cinnamon, cinnamon stick, nutmeg, ground nutmeg,
    ground ginger, allspice, ground allspice, ground clove, whole clove, cardamom, cardamom pod,
    ground cardamom, star anise, fennel seed, mustard seed, mustard powder, dry mustard,
    english mustard powder, nigella seed, onion seed, caraway seed, oregano, dried oregano,
    dried thyme, dried basil, dried parsley, dried rosemary, dried mint, dried dill, dried sage,
    dried tarragon, mixed herb, dried mixed herb, herbes de provence, italian seasoning,
    italian herb, bay leaf, dried bay leaf, chinese five spice, five spice, za atar, zaatar,
    sumac, ras el hanout, cajun seasoning, cajun spice, creole seasoning, jerk seasoning,
    taco seasoning, fajita seasoning, old bay, garlic powder, garlic granule, onion powder,
    onion granule, saffron, msg, sesame seed, black sesame seed, fenugreek, asafoetida,
    dried chilli, kashmiri chilli powder, smoked salt, seasoning, all spice, mixed spice,
    pumpkin spice, pumpkin pie spice, everything bagel seasoning, peri peri seasoning
  `,
  condiments: `
    oil, olive oil, extra virgin olive oil, light olive oil, vegetable oil, sunflower oil,
    rapeseed oil, canola oil, sesame oil, toasted sesame oil, coconut oil, groundnut oil,
    peanut oil, avocado oil, chilli oil, chili oil, truffle oil, cooking spray, frylight, vinegar,
    balsamic vinegar, balsamic, balsamic glaze, white wine vinegar, red wine vinegar, sherry vinegar,
    cider vinegar, apple cider vinegar, rice vinegar, rice wine vinegar, malt vinegar,
    white vinegar, distilled vinegar, soy sauce, light soy sauce, dark soy sauce, low sodium soy sauce,
    tamari, fish sauce, oyster sauce, hoisin, hoisin sauce, sweet chilli sauce, sweet chili sauce,
    sriracha, hot sauce, tabasco, chilli sauce, chili sauce, worcestershire sauce, worcester sauce,
    ketchup, tomato ketchup, mayonnaise, mayo, mustard, dijon mustard, dijon, wholegrain mustard,
    whole grain mustard, english mustard, yellow mustard, american mustard, honey mustard,
    bbq sauce, barbecue sauce, brown sauce, hp sauce, honey, runny honey, maple syrup, harissa,
    harissa paste, rose harissa, tahini, miso, miso paste, white miso, red miso, gochujang,
    curry paste, red curry paste, green curry paste, thai red curry paste, thai green curry paste,
    korma paste, tikka paste, tikka masala paste, rogan josh paste, pasta sauce, marinara,
    marinara sauce, bolognese sauce, salsa, mint sauce, mint jelly, horseradish, horseradish sauce,
    teriyaki sauce, teriyaki, mirin, rice wine, shaoxing wine, shaoxing rice wine, cooking wine,
    black bean sauce, chilli bean paste, doubanjiang, ponzu, liquid smoke, ranch, ranch dressing,
    salad dressing, caesar dressing, tartar sauce, tartare sauce, pickle relish, relish,
    mango chutney, chutney, piccalilli, aioli, sambal oelek, chipotle paste, chipotle in adobo,
    adobo sauce, enchilada sauce, tomato chutney, peri peri sauce, kecap manis, vegemite, marmite
  `,
  drinks: `
    water, still water, sparkling water, mineral water, soda water, club soda, tonic water, tonic,
    orange juice, apple juice, cranberry juice, pineapple juice, tomato juice, juice, coffee,
    ground coffee, coffee bean, instant coffee, espresso, tea, tea bag, green tea, herbal tea,
    beer, lager, ale, stout, wine, red wine, white wine, rose wine, dry white wine, prosecco,
    champagne, cava, cider, lemonade, cola, coke, ginger beer, ginger ale, cordial, squash drink,
    rum, dark rum, white rum, vodka, gin, whisky, whiskey, bourbon, brandy, cognac, sherry,
    dry sherry, port, vermouth, marsala, marsala wine, triple sec, cointreau, kahlua, amaretto,
    milkshake, smoothie, energy drink, hot chocolate, drinking chocolate
  `,
  snacks: `
    crisp, potato crisp, tortilla chip, corn chip, chip, potato chip, popcorn, cracker,
    cream cracker, water cracker, biscuit, digestive, digestive biscuit, cookie, graham cracker,
    rich tea, ginger nut, oatcake, rice cake, pretzel, breadstick, grissini, cereal bar,
    granola bar, flapjack, chocolate bar, sweet, candy, gummy, jelly sweet, trail mix, salted peanut,
    dry roasted peanut, nacho, pork scratching, beef jerky, jerky, dried mango, cake, muffin,
    doughnut, donut, brownie, wafer, ice cream cone
  `,
  household: `
    bin bag, bin liner, trash bag, garbage bag, kitchen roll, kitchen towel, paper towel,
    toilet roll, toilet paper, loo roll, tissue, washing up liquid, dish soap, dishwashing liquid,
    dishwasher tablet, dishwasher salt, rinse aid, laundry detergent, washing powder, washing liquid,
    laundry pod, fabric softener, fabric conditioner, foil, tin foil, aluminium foil, aluminum foil,
    cling film, plastic wrap, saran wrap, baking paper, parchment paper, greaseproof paper,
    sandwich bag, freezer bag, ziplock bag, food bag, sponge, scourer, bleach, cleaning spray,
    surface spray, antibacterial spray, hand soap, hand wash, soap, shampoo, conditioner,
    shower gel, toothpaste, toothbrush, deodorant, razor, cotton bud, battery, light bulb,
    cat food, cat litter, dog food, dog treat, pet food, nappy, diaper, baby wipe, wipe,
    sanitary pad, tampon, plaster, band aid, paracetamol, ibuprofen, candle, match, napkin,
    paper plate, cocktail stick, toothpick, skewer, muffin case, cupcake case
  `,
  other: "",
};

/** foodKey → aisle, built once. */
const GUESSES: Map<string, AisleId> = (() => {
  const map = new Map<string, AisleId>();
  for (const aisle of AISLES) {
    for (const entry of DICTIONARY[aisle.id].split(",")) {
      const key = foodKey(entry.trim());
      // First listing wins, so an entry repeated in a later aisle by mistake
      // cannot silently move a food.
      if (key && !map.has(key)) map.set(key, aisle.id);
    }
  }
  return map;
})();

/** How many foods the built-in dictionary knows, for the tests. */
export const DICTIONARY_SIZE = GUESSES.size;

/**
 * The built-in guess for a food key:
 *
 *  1. words that say where a thing comes from beat what it is — "frozen peas",
 *     "tinned tomatoes", "canned tuna";
 *  2. the whole key, if the dictionary has it;
 *  3. the longest run of consecutive words the dictionary has, the rightmost
 *     when two runs are equally long — English puts the food last, so
 *     "chicken stock" is stock, and "beef tomato" is a tomato;
 *  4. otherwise Other.
 *
 * (Step 3 includes the last word on its own, so "maldon salt" is salt.)
 */
export function guessAisle(key: string): AisleId {
  const words = key.split(" ").filter(Boolean);
  if (words.length === 0) return "other";
  if (words[0] === "frozen") return "frozen";
  if (words.includes("tinned") || words.includes("canned")) return "tins-jars";

  const whole = GUESSES.get(words.join(" "));
  if (whole) return whole;

  for (let len = words.length - 1; len >= 1; len--) {
    for (let start = words.length - len; start >= 0; start--) {
      const hit = GUESSES.get(words.slice(start, start + len).join(" "));
      if (hit) return hit;
    }
  }
  return "other";
}

/** The household's correction when there is one, else the built-in guess. */
export function aisleFor(key: string, corrections: Record<string, string> = {}): AisleId {
  const corrected = corrections[key];
  return isAisleId(corrected) ? corrected : guessAisle(key);
}
