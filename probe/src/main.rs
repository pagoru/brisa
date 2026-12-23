#![allow(dead_code)]
mod usage { mod disk; mod gpu; pub mod measure; mod programs; }
use sysinfo::*; use std::time::*;
fn main(){
  let mut s=System::new().unwrap(); let k=ProcessRefreshKind::nothing;
  let exe=|k:ProcessRefreshKind|k.with_exe(UpdateKind::OnlyIfNotSet).without_tasks();
  s.refresh_processes_specifics(ProcessesToUpdate::All,true,exe(k().with_cpu().with_memory().with_disk_usage().with_gpu_usage()));
  for (n,kind) in [("exe",exe(k())),("none",k().without_tasks()),("cpu",k().with_cpu().without_tasks()),("mem",k().with_memory().without_tasks()),("disk",k().with_disk_usage().without_tasks()),("gpu",k().with_gpu_usage().without_tasks()),("all",exe(k().with_cpu().with_memory().with_disk_usage().with_gpu_usage()))] {
    let mut v=vec![]; for _ in 0..5 { std::thread::sleep(Duration::from_millis(300)); let t=Instant::now(); s.refresh_processes_specifics(ProcessesToUpdate::All,true,kind); v.push(t.elapsed().as_micros()); } println!("{n} {v:?}");
  }
  let t=Instant::now(); s.refresh_cpu_usage(); println!("global cpu {:?}",t.elapsed());
  let t=Instant::now(); s.refresh_memory_specifics(MemoryRefreshKind::nothing().with_ram()); println!("ram {:?}",t.elapsed());
  let t=Instant::now(); let n=s.processes().keys().filter(|p|usage::measure::works_for(p.as_u32()).is_some()).count(); println!("works_for {n} {:?}",t.elapsed());
  let t=Instant::now(); let n=s.processes().values().filter(|p|p.session_id().is_some()).count(); println!("session {n} of {} {:?}",s.processes().len(),t.elapsed());
  let mut g=Gpus::new_with_refreshed_list().unwrap(); let t=Instant::now(); g.refresh(true); println!("gpus {:?}",t.elapsed());
  let mut d=Disks::new_with_refreshed_list_specifics(DiskRefreshKind::nothing().with_io_usage()).unwrap(); let t=Instant::now(); d.refresh_specifics(true,DiskRefreshKind::nothing().with_io_usage()); println!("disks {} {:?}",d.len(),t.elapsed());
}
