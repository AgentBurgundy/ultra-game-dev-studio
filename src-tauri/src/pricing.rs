use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize, Clone, Debug)]
pub struct ModelPrice {
    pub input: f64,
    pub output: f64,
    pub cache_write_5m: f64,
    pub cache_write_1h: f64,
    pub cache_read: f64,
}

#[derive(Deserialize, Debug)]
struct PricingFile {
    prices_per_mtok_usd: HashMap<String, ModelPrice>,
}

pub struct Pricing {
    prices: HashMap<String, ModelPrice>,
}

impl Pricing {
    pub fn from_json(s: &str) -> Result<Self, String> {
        let f: PricingFile = serde_json::from_str(s).map_err(|e| e.to_string())?;
        Ok(Self { prices: f.prices_per_mtok_usd })
    }

    pub fn lookup(&self, model: &str) -> Option<&ModelPrice> {
        if let Some(p) = self.prices.get(model) {
            return Some(p);
        }
        let lower = model.to_lowercase();
        if let Some(p) = self.prices.get(&lower) {
            return Some(p);
        }
        // A server's local tag can contain a cloud model's name without
        // sharing that provider's pricing.
        if lower.starts_with(crate::ollama::PREFIX) { return None; }
        // Match on a contained key, e.g. "anthropic/claude-opus-5-5".
        self.prices.iter().find(|(k, _)| lower.contains(k.as_str())).map(|(_, v)| v)
    }

    /// Returns None when the model has no verified price entry. We never guess.
    pub fn estimate(
        &self,
        model: &str,
        input: i64,
        output: i64,
        cache_read: i64,
        cache_write_5m: i64,
        cache_write_1h: i64,
    ) -> Option<f64> {
        let p = self.lookup(model)?;
        let m = 1_000_000.0;
        Some(
            (input as f64 * p.input
                + output as f64 * p.output
                + cache_read as f64 * p.cache_read
                + cache_write_5m as f64 * p.cache_write_5m
                + cache_write_1h as f64 * p.cache_write_1h)
                / m,
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const JSON: &str = include_str!("../pricing.json");

    #[test]
    fn prices_known_model() {
        let p = Pricing::from_json(JSON).unwrap();
        // 48,942 tokens of 1-hour cache write on opus-5-5 at $8/MTok.
        let cost = p.estimate("claude-opus-5-5", 2, 4, 17_421, 0, 48_942).unwrap();
        let expected = (2.0 * 4.0 + 4.0 * 20.0 + 17_421.0 * 0.20 + 48_942.0 * 8.0) / 1_000_000.0;
        assert!((cost - expected).abs() < 1e-9, "got {cost}, want {expected}");
    }

    #[test]
    fn unknown_model_is_unpriced_not_guessed() {
        let p = Pricing::from_json(JSON).unwrap();
        assert!(p.estimate("MiniMax-M4", 100, 100, 0, 0, 0).is_none());
        assert!(p.estimate("MiniMax-M3.1-Flash", 100, 100, 0, 0, 0).is_none());
    }

    #[test]
    fn matches_provider_prefixed_ids() {
        let p = Pricing::from_json(JSON).unwrap();
        assert!(p.lookup("anthropic/claude-opus-5-5").is_some());
        assert!(p.lookup("CLAUDE-OPUS-5-5").is_some());
    }

    #[test]
    fn cache_read_is_cheap_relative_to_input() {
        let p = Pricing::from_json(JSON).unwrap();
        let read = p.estimate("claude-opus-5-5", 0, 0, 1_000_000, 0, 0).unwrap();
        let fresh = p.estimate("claude-opus-5-5", 1_000_000, 0, 0, 0, 0).unwrap();
        assert!(read < fresh * 0.1, "cache read {read} should be <10% of fresh {fresh}");
    }
}
