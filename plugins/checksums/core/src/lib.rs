use brisa_api::prelude::*;
use sha2::{Digest, Sha256};

#[derive(Serialize)]
struct Sum {
    size: usize,
    sum: String,
}

#[brisa_api::plugin]
fn start(brisa: Brisa) -> Result<()> {
    let host = brisa.clone();
    brisa.answer("sum", move |path: String| {
        let data = host.files().read_bytes(&path)?;
        let sum = Sha256::digest(&data).iter().map(|byte| format!("{byte:02x}")).collect();
        Ok(Sum { size: data.len(), sum })
    });
    Ok(())
}
