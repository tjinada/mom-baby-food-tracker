// Environment configuration
export const config = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  mongoUri: process.env.MONGO_URI || 'mongodb://localhost:27017/mom-baby-food-tracker',
  // USDA FoodData Central (free key from https://fdc.nal.usda.gov/api-key-signup). DEMO_KEY works for light use.
  usdaApiKey: process.env.USDA_API_KEY || 'DEMO_KEY',
  isDevelopment: process.env.NODE_ENV !== 'production',
  isProduction: process.env.NODE_ENV === 'production',
};
