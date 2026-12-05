/**
 * Fresh Mart Shared Product & Category Photograph Resolver
 * Maps real local photographs by exact brand/SKU match, product subtype, or category fallback.
 */
(function (window) {
  "use strict";

  const DEFAULT_FALLBACK_IMAGE = "images/products/grocery-fallback.webp";

  // Reserved for verified exact packaged brand/SKU photographs (never fabricated).
  const EXACT_SKU_IMAGE_MAP = Object.freeze({});
  const EXACT_BRAND_PRODUCT_MAP = Object.freeze({});

  // Context-disambiguated rules checked first (category keyword + product subtype keyword).
  const CONTEXT_SUBTYPE_RULES = [
    { catTokens: ["frozen"], prodPattern: /\b(meals?|dinners?|entrees?)\b/, image: "images/products/frozen-meals.webp" },
    { catTokens: ["frozen"], prodPattern: /\b(veggies|vegetables?|peas|corn)\b/, image: "images/products/frozen-veggies.webp" },
    { catTokens: ["pet"], prodPattern: /\b(treats?|chews?|bones?)\b/, image: "images/products/pet-treats.webp" },
    { catTokens: ["deli"], prodPattern: /\b(prepared|sandwich(?:es)?|sub|subs|platter)\b/, image: "images/products/deli-prepared.webp" },
  ];

  // Ordered longest/most-specific phrase first with word-boundary safety.
  const SUBTYPE_PHOTO_RULES = [
    { pattern: /\borange juice\b/, image: "images/products/orange-juice.webp" },
    { pattern: /\benergy drinks?\b/, image: "images/products/energy-drinks.webp" },
    { pattern: /\bbaking mix\b/, image: "images/products/baking-mix.webp" },
    { pattern: /\bhard candy\b/, image: "images/products/hard-candy.webp" },
    { pattern: /\bhot sauce\b/, image: "images/products/hot-sauce.webp" },
    { pattern: /\bsoy sauce\b/, image: "images/products/soy-sauce.webp" },
    { pattern: /\bcold cuts\b/, image: "images/products/cold-cuts.webp" },
    { pattern: /\bice cream\b/, image: "images/products/ice-cream.webp" },
    { pattern: /\bcat food\b/, image: "images/products/cat-food.webp" },
    { pattern: /\bdog food\b/, image: "images/products/dog-food.webp" },
    { pattern: /\bpet treats?\b/, image: "images/products/pet-treats.webp" },

    { pattern: /\bbagels?\b/, image: "images/products/bagels.webp" },
    { pattern: /\b(bread|loaves?|baguette|toast|buns?)\b/, image: "images/products/bread.webp" },
    { pattern: /\b(cakes?|cupcakes?|cheesecake)\b/, image: "images/products/cakes.webp" },
    { pattern: /\b(pastr(?:y|ies)|croissants?|donuts?|doughnuts?|danish|muffins?)\b/, image: "images/products/pastries.webp" },
    { pattern: /\b(flour|wheat flour|atta|maida)\b/, image: "images/products/flour.webp" },
    { pattern: /\bsugars?\b/, image: "images/products/sugar.webp" },
    { pattern: /\byeast\b/, image: "images/products/yeast.webp" },
    { pattern: /\b(coffee|espresso)\b/, image: "images/products/coffee.webp" },
    { pattern: /\bjuice\b/, image: "images/products/juice.webp" },
    { pattern: /\b(soda|cola|pop)\b/, image: "images/products/soda.webp" },
    { pattern: /\b(tea|chai|matcha)\b/, image: "images/products/tea.webp" },
    { pattern: /\b(water|mineral water)\b/, image: "images/products/water.webp" },
    { pattern: /\bbars?\b/, image: "images/products/bars.webp" },
    { pattern: /\b(cereal|corn ?flakes)\b/, image: "images/products/cereal.webp" },
    { pattern: /\bgranola\b/, image: "images/products/granola.webp" },
    { pattern: /\b(oatmeal|oats)\b/, image: "images/products/oatmeal.webp" },
    { pattern: /\bchocolates?\b/, image: "images/products/chocolate.webp" },
    { pattern: /\b(gummies|gummy)\b/, image: "images/products/gummies.webp" },
    { pattern: /\bmints?\b/, image: "images/products/mints.webp" },
    { pattern: /\bketchup\b/, image: "images/products/ketchup.webp" },
    { pattern: /\bmustard\b/, image: "images/products/mustard.webp" },
    { pattern: /\b(spices?|masala|pepper|cumin|turmeric)\b/, image: "images/products/spices.webp" },
    { pattern: /\bbutter\b/, image: "images/products/butter.webp" },
    { pattern: /\b(cheese|cheddar|mozzarella|paneer)\b/, image: "images/products/cheese.webp" },
    { pattern: /\beggs?\b/, image: "images/products/eggs.webp" },
    { pattern: /\bmilk\b/, image: "images/products/milk.webp" },
    { pattern: /\b(yogurt|yoghurt|curd)\b/, image: "images/products/yogurt.webp" },
    { pattern: /\bpizzas?\b/, image: "images/products/pizza.webp" },
    { pattern: /\b(noodles?|ramen)\b/, image: "images/products/noodles.webp" },
    { pattern: /\b(pasta|spaghetti|penne|macaroni)\b/, image: "images/products/pasta.webp" },
    { pattern: /\bquinoa\b/, image: "images/products/quinoa.webp" },
    { pattern: /\b(rice|basmati)\b/, image: "images/products/rice.webp" },
    { pattern: /\b(beef|steak)\b/, image: "images/products/beef.webp" },
    { pattern: /\b(chicken|poultry)\b/, image: "images/products/chicken.webp" },
    { pattern: /\b(fish|salmon|tuna|cod)\b/, image: "images/products/fish.webp" },
    { pattern: /\b(pork|bacon|ham)\b/, image: "images/products/pork.webp" },
    { pattern: /\b(shrimp|prawns?)\b/, image: "images/products/shrimp.webp" },
    { pattern: /\bbowls?\b/, image: "images/products/bowls.webp" },
    { pattern: /\bsalads?\b/, image: "images/products/salads.webp" },
    { pattern: /\bsoups?\b/, image: "images/products/soups.webp" },
    { pattern: /\b(wraps?|burritos?)\b/, image: "images/products/wraps.webp" },
    { pattern: /\bbiscuits?\b/, image: "images/products/biscuits.webp" },
    { pattern: /\bchips\b/, image: "images/products/chips.webp" },
    { pattern: /\bcookies?\b/, image: "images/products/cookies.webp" },
    { pattern: /\bcrackers?\b/, image: "images/products/crackers.webp" },
    { pattern: /\b(nuts?|almonds?|cashews?|walnuts?|peanuts?|pistachios?)\b/, image: "images/products/nuts.webp" },
    { pattern: /\bpopcorn\b/, image: "images/products/popcorn.webp" },
    { pattern: /\b(beer|lager|ale)\b/, image: "images/products/beer.webp" },
    { pattern: /\b(spirits?|whisky|whiskey|vodka|rum|gin)\b/, image: "images/products/spirits.webp" },
    { pattern: /\bwine\b/, image: "images/products/wine.webp" },
  ];

  // Exact Category Name -> Genuine Category Photograph + Lucide Icon
  const EXACT_CATEGORY_VISUALS = {
    "alcohol": { icon: "wine", image: "images/categories/cat-alcohol.webp" },
    "bakery": { icon: "croissant", image: "images/categories/cat-bakery.webp" },
    "baking": { icon: "wheat", image: "images/categories/cat-baking.webp" },
    "beverages": { icon: "coffee", image: "images/categories/cat-beverages.webp" },
    "breakfast & cereal": { icon: "cup-soda", image: "images/categories/cat-breakfast.webp" },
    "candy": { icon: "candy", image: "images/categories/cat-candy.webp" },
    "condiments/sauces/spices": { icon: "flame", image: "images/categories/cat-condiments.webp" },
    "dairy": { icon: "milk", image: "images/categories/cat-dairy.webp" },
    "dairy & eggs": { icon: "egg", image: "images/categories/cat-dairy-eggs.webp" },
    "deli": { icon: "utensils", image: "images/categories/cat-deli.webp" },
    "frozen foods": { icon: "snowflake", image: "images/categories/cat-frozen.webp" },
    "grains and pasta": { icon: "wheat", image: "images/categories/cat-grains.webp" },
    "grocery": { icon: "shopping-basket", image: "images/categories/cat-grocery.webp" },
    "meat and seafood": { icon: "beef", image: "images/categories/cat-meat.webp" },
    "pet food": { icon: "paw-print", image: "images/categories/cat-pet.webp" },
    "prepared meals": { icon: "soup", image: "images/categories/cat-prepared.webp" },
    "snacks": { icon: "cookie", image: "images/categories/cat-snacks.webp" },
    "snacks/cookies/chips": { icon: "cookie", image: "images/categories/cat-snacks.webp" },
  };

  // Fallback token rules for newly created categories.
  const CATEGORY_TOKEN_VISUALS = [
    { tokens: ["alcohol", "wine", "beer", "liquor"], icon: "wine", image: "images/categories/cat-alcohol.webp" },
    { tokens: ["bakery", "bread", "pastry"], icon: "croissant", image: "images/categories/cat-bakery.webp" },
    { tokens: ["baking", "flour", "sugar"], icon: "wheat", image: "images/categories/cat-baking.webp" },
    { tokens: ["beverage", "drink", "coffee", "tea", "juice"], icon: "coffee", image: "images/categories/cat-beverages.webp" },
    { tokens: ["breakfast", "cereal", "oat"], icon: "cup-soda", image: "images/categories/cat-breakfast.webp" },
    { tokens: ["candy", "sweet", "chocolate"], icon: "candy", image: "images/categories/cat-candy.webp" },
    { tokens: ["condiment", "sauce", "spice", "herb"], icon: "flame", image: "images/categories/cat-condiments.webp" },
    { tokens: ["egg"], icon: "egg", image: "images/categories/cat-dairy-eggs.webp" },
    { tokens: ["dairy", "milk", "cheese"], icon: "milk", image: "images/categories/cat-dairy.webp" },
    { tokens: ["deli", "charcuterie"], icon: "utensils", image: "images/categories/cat-deli.webp" },
    { tokens: ["frozen", "ice cream"], icon: "snowflake", image: "images/categories/cat-frozen.webp" },
    { tokens: ["grain", "pasta", "rice", "pulse"], icon: "wheat", image: "images/categories/cat-grains.webp" },
    { tokens: ["meat", "seafood", "poultry", "fish"], icon: "beef", image: "images/categories/cat-meat.webp" },
    { tokens: ["pet"], icon: "paw-print", image: "images/categories/cat-pet.webp" },
    { tokens: ["prepared", "meal", "salad", "soup"], icon: "soup", image: "images/categories/cat-prepared.webp" },
    { tokens: ["snack", "chip", "cookie", "nut"], icon: "cookie", image: "images/categories/cat-snacks.webp" },
    { tokens: ["fruit", "vegetable", "produce", "organic"], icon: "apple", image: "images/categories/cat-produce.webp" },
  ];

  function normalizeText(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/\s+/g, " ");
  }

  function resolveCategoryVisual(categoryName) {
    const norm = normalizeText(categoryName);
    if (norm && EXACT_CATEGORY_VISUALS[norm]) {
      return EXACT_CATEGORY_VISUALS[norm];
    }
    for (let i = 0; i < CATEGORY_TOKEN_VISUALS.length; i += 1) {
      if (CATEGORY_TOKEN_VISUALS[i].tokens.some((tok) => norm.includes(tok))) {
        return CATEGORY_TOKEN_VISUALS[i];
      }
    }
    return { icon: "package", image: DEFAULT_FALLBACK_IMAGE };
  }

  function resolveProductImage(product, categoryName = "") {
    const p = product || {};
    const skuKey = normalizeText(p.sku);
    if (skuKey && EXACT_SKU_IMAGE_MAP[skuKey]) {
      return EXACT_SKU_IMAGE_MAP[skuKey];
    }

    const brandKey = normalizeText(p.brand);
    const nameKey = normalizeText(p.productName || p.product_name || p.name);
    if (brandKey && nameKey) {
      const compositeKey = `${brandKey}::${nameKey}`;
      if (EXACT_BRAND_PRODUCT_MAP[compositeKey]) {
        return EXACT_BRAND_PRODUCT_MAP[compositeKey];
      }
    }

    const catLower = normalizeText(categoryName || p.categoryName || p.category_name);
    for (let i = 0; i < CONTEXT_SUBTYPE_RULES.length; i += 1) {
      const rule = CONTEXT_SUBTYPE_RULES[i];
      if (rule.catTokens.some((tok) => catLower.includes(tok)) && rule.prodPattern.test(nameKey)) {
        return rule.image;
      }
    }

    for (let i = 0; i < SUBTYPE_PHOTO_RULES.length; i += 1) {
      if (SUBTYPE_PHOTO_RULES[i].pattern.test(nameKey)) {
        return SUBTYPE_PHOTO_RULES[i].image;
      }
    }

    if (catLower) {
      return resolveCategoryVisual(catLower).image;
    }

    return DEFAULT_FALLBACK_IMAGE;
  }

  window.FreshMartProductImages = Object.freeze({
    DEFAULT_FALLBACK_IMAGE,
    EXACT_SKU_IMAGE_MAP,
    EXACT_BRAND_PRODUCT_MAP,
    SUBTYPE_PHOTO_RULES,
    EXACT_CATEGORY_VISUALS,
    resolveCategoryVisual,
    resolveProductImage,
  });
})(window);
