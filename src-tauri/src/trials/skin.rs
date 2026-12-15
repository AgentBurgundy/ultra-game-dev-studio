//! Reject unusable animation sources before creating either agent workspace.
//! The renderer also runs the complete production mesh checks on the snapshot.
use serde_json::Value;
use std::collections::HashSet;

fn index(value: &Value) -> Result<usize, String> {
    value.as_u64().and_then(|n| n.try_into().ok()).ok_or_else(|| "Invalid GLB index or length.".into())
}
fn offset(value: &Value) -> Result<usize, String> {
    if value.is_null() { Ok(0) } else { index(value) }
}

struct Attribute<'a> {
    bytes: &'a [u8],
    stride: usize,
    width: usize,
}
impl Attribute<'_> {
    fn read(&self, vertex: usize, lane: usize) -> f32 {
        let p = vertex * self.stride + lane * self.width;
        let src = &self.bytes[p..p + self.width];
        match self.width {
            1 => f32::from(src[0]),
            2 => f32::from(u16::from_le_bytes([src[0], src[1]])),
            _ => f32::from_le_bytes([src[0], src[1], src[2], src[3]]),
        }
    }
    fn weight(&self, v: usize, lane: usize) -> f32 {
        self.read(v,lane) / match self.width {1 => 255.,2 => 65535.,_ => 1.}
    }
}

fn attribute<'a>(doc: &Value, bin: &'a [u8], access: &Value, count: usize, weights: bool) -> Result<Attribute<'a>,String> {
    let id = index(access)?;
    let a = &doc["accessors"][id];
    let view = &doc["bufferViews"][index(&a["bufferView"])?];
    let bad = || format!("Unsupported skin accessor #{id}. Export dense, uncompressed VEC4 skin data.");
    let width = match index(&a["componentType"])? {
        5121 => 1, 5123 => 2, 5126 if weights => 4, _ => return Err(bad()),
    };
    if !a["sparse"].is_null() || a["type"] != "VEC4" || index(&a["count"])? != count ||
       a["normalized"].as_bool().unwrap_or(false) != (weights && width < 4) || view["buffer"] != 0 {
        return Err(bad());
    }
    let start=offset(&view["byteOffset"])?;
    let end=start.checked_add(index(&view["byteLength"])?).ok_or_else(bad)?;
    let data=bin.get(start..end).and_then(|v| v.get(offset(&a["byteOffset"]).ok()?..)).ok_or_else(bad)?;
    let stride=if view["byteStride"].is_null() { width*4 } else { index(&view["byteStride"])? };
    if count==0 || stride<width*4 || stride%width!=0 || data.len()<width*4 ||
        (count-1)>(data.len()-width*4)/stride { return Err(bad()); }
    Ok(Attribute{bytes:data,width,stride})
}

pub(super) fn validate(doc: &Value, data: &[u8]) -> Result<(), String> {
    let bad="Animation tests need an active, skinned GLB with embedded buffers. Run a rigging comparison first.";
    let chunk=20usize.checked_add(u32::from_le_bytes(data.get(12..16).ok_or(bad)?.try_into().unwrap()) as usize).ok_or(bad)?;
    let sizes=data.get(chunk..).ok_or(bad)?;
    if sizes.get(4..8)!=Some(b"BIN\0") || !doc["buffers"][0]["uri"].is_null() {return Err(bad.into())}
    let bin=sizes[8..].get(..index(&doc["buffers"][0]["byteLength"])?).ok_or(bad)?;
    let mut active=HashSet::new();
    let mut stack=doc["scenes"][offset(&doc["scene"])?]["nodes"].as_array().ok_or(bad)?.iter().collect::<Vec<_>>();
    while let Some(item)=stack.pop() {
        let node=index(item)?;
        if !active.insert(node) || !doc["nodes"][node].is_object() {return Err("Invalid active scene hierarchy.".into())}
        if let Some(children)=doc["nodes"][node]["children"].as_array() {stack.extend(children)}
    }
    let mut found=false;
    let mut budget=4_000_000usize;
    for &id in &active {
        let node=&doc["nodes"][id];
        if node["skin"].is_null() || node["mesh"].is_null() {continue}
        let skin=&doc["skins"][index(&node["skin"])?];
        let joints=skin["joints"].as_array().filter(|v|!v.is_empty()).ok_or(bad)?;
        let mut seen=HashSet::new();
        for joint in joints {
            let j=index(joint)?;
            if !active.contains(&j) || !seen.insert(j) {return Err(format!("Detached or duplicate skin joint #{j}."))}
        }
        for p in doc["meshes"][index(&node["mesh"])?]["primitives"].as_array().ok_or(bad)? {
            let attrs=&p["attributes"];
            let count=index(&doc["accessors"][index(&attrs["POSITION"])?]["count"])?;
            let mut sets=Vec::new();
            let count_attrs=attrs.as_object().ok_or(bad)?.keys().filter(|key| key.starts_with("JOINTS_") || key.starts_with("WEIGHTS_")).count();
            if count_attrs==0 || count_attrs%2!=0 {return Err(bad.into())}
            for n in 0..(count_attrs/2) {
                budget=budget.checked_sub(count).ok_or("Split the skin into smaller assets for inspection.")?;
                sets.push((attribute(doc,bin,&attrs[format!("JOINTS_{n}")],count,false)?,
                    attribute(doc,bin,&attrs[format!("WEIGHTS_{n}")],count,true)?));
            }
            for vertex in 0..count {
                let mut sum=0.;
                for (indices,weights) in &sets {
                    for lane in 0..4 {
                        let joint=indices.read(vertex,lane) as usize;
                        let w=weights.weight(vertex,lane);
                        if joint>=joints.len() || !(0.0..=1.0).contains(&w) {
                            return Err(format!("Invalid joint #{joint} or weight at vertex {vertex} of node #{id}."));
                        }
                        sum+=w;
                    }
                }
                if (sum-1f32).abs()>=0.01 {return Err(format!("Normalize skin weights on vertex {vertex} of node #{id} (total {sum})."))}
            }
            found=true;
        }
    }
    if !found {return Err(bad.into())}
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_unbound_or_zero_weight_before_preparing_lanes() {
        let mut doc=serde_json::json!({
            "scenes":[{"nodes":[0,1]}],"nodes":[{"mesh":0,"skin":0},{}],"skins":[{"joints":[1]}],
            "buffers":[{"byteLength":8}],"bufferViews":[{"buffer":0,"byteLength":8}],
            "accessors":[{"count":1},{"bufferView":0,"componentType":5121,"type":"VEC4","count":1},
                {"bufferView":0,"componentType":5121,"type":"VEC4","count":1,"byteOffset":4,"normalized":true}],
            "meshes":[{"primitives":[{"attributes":{"POSITION":0,"JOINTS_0":1,"WEIGHTS_0":2}}]}]
        });
        let mut data=vec![0;36];
        data[24..28].copy_from_slice(b"BIN\0");
        assert!(validate(&doc,&data).unwrap_err().contains("vertex 0"));
        data[32]=255;
        validate(&doc,&data).unwrap();
        doc["scenes"][0]["nodes"]=serde_json::json!([0]);
        assert!(validate(&doc,&data).unwrap_err().contains("joint #1"));
        doc["scenes"][0]["nodes"]=serde_json::json!([1]);
        assert!(validate(&doc,&data).is_err());
    }
}
