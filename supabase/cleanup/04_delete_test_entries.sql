  -- ============================================================================================================
  -- DELETE ONLY THE CLEARLY TEST RECORDS (chosen from the live data on 29-12-2026).
  -- Take a backup first (Supabase → Database → Backups). Deleting cannot be undone.
  -- Paste the WHOLE file into a new SQL-editor tab and press Run once. It is one transaction: if it fails, nothing is deleted.
  -- The last result shows what happened to each record.
  --
  --   bills     SB-2627-0005 … 0008                     only if the bill is to the account "test customer"
  --   vouchers  BR-2627-0002 … 0005, BP-2627-0001,      only if one side of the voucher is "test bank",
  --             CNW-2627-0001                           "test sales" or "test customer"
  --   supplier  test
  --   customers Sigma Valves, Metro Electricals,        only if no document names them
  --             Nova Hydraulics, Sample Customer
  --
  -- A bill that one of these vouchers had paid (or credited) shows as pending again.
  -- Jobs, stock, dispatches, orders, quotations, products and every other record are not touched.
  -- ============================================================================================================
  begin;

  drop table if exists cleanup_result;
  create temp table cleanup_result (kind text, ref text, result text);

  do $$
  declare
    test_names constant text[] := array['test bank', 'test sales', 'test customer'];
    r text;
    n int;
  begin
    -- vouchers first (their links to bills go with them)
    foreach r in array array['BR-2627-0002', 'BR-2627-0003', 'BR-2627-0004', 'BR-2627-0005', 'BP-2627-0001', 'CNW-2627-0001'] loop
      delete from acc_vouchers v
      where v.voucher_no = r
        and exists (select 1 from acc_accounts a where a.id in (v.from_account_id, v.to_account_id) and lower(btrim(a.name)) = any (test_names));
      get diagnostics n = row_count;
      insert into cleanup_result values ('voucher', r, case when n > 0 then 'deleted' else 'left: not found, or not a test entry' end);
    end loop;

    foreach r in array array['SB-2627-0005', 'SB-2627-0006', 'SB-2627-0007', 'SB-2627-0008'] loop
      delete from acc_bills b
      where b.bill_no = r
        and exists (select 1 from acc_accounts a where a.id = b.account_id and lower(btrim(a.name)) = 'test customer');
      get diagnostics n = row_count;
      insert into cleanup_result values ('bill', r, case when n > 0 then 'deleted' else 'left: not found, or not a test entry' end);
    end loop;

    -- a supplier / customer that is still named somewhere is refused by the database: it is kept and the reason is shown
    begin
      delete from suppliers where code = 'SUP-0001' and lower(btrim(name)) = 'test';
      get diagnostics n = row_count;
      insert into cleanup_result values ('supplier', 'test', case when n > 0 then 'deleted' else 'left: not found' end);
    exception when others then
      insert into cleanup_result values ('supplier', 'test', 'left: ' || sqlerrm);
    end;

    foreach r in array array['Sigma Valves Pvt. Ltd.', 'Metro Electricals', 'Nova Hydraulics', 'Sample Customer Pvt. Ltd.'] loop
      begin
        delete from customers where name = r;
        get diagnostics n = row_count;
        insert into cleanup_result values ('customer', r, case when n > 0 then 'deleted' else 'left: not found' end);
      exception when others then
        insert into cleanup_result values ('customer', r, 'left: ' || sqlerrm);
      end;
    end loop;
  end $$;

  commit;

  select * from cleanup_result order by kind, ref;
