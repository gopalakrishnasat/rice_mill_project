import { Route } from '@angular/router';
import { LoginComponent } from './features/auth/login/login.component';
import { DashboardPlaceholderComponent } from './features/dashboard/dashboard-placeholder.component';
import { UserManagementComponent } from './features/users/user-management.component';
import { CustomersComponent } from './features/customers/customers.component';
import { CustomerDetailComponent } from './features/customers/customer-detail.component';
import { CustomerStatementPrintComponent } from './features/customers/customer-statement-print.component';
import { InvoiceListComponent } from './features/invoices/invoice-list.component';
import { InvoiceCreateComponent } from './features/invoices/invoice-create.component';
import { InvoicePrintComponent } from './features/invoices/invoice-print.component';
import { ProductsComponent } from './features/products/products.component';
import { CompanyDetailsComponent } from './features/company/company-details.component';
import { BillInvoiceListComponent } from './features/bill-invoices/bill-invoice-list.component';
import { BillInvoiceCreateComponent } from './features/bill-invoices/bill-invoice-create.component';
import { BillInvoicePrintComponent } from './features/bill-invoices/bill-invoice-print.component';
import { BillCustomersComponent } from './features/bill-customers/bill-customers.component';
import { BillCustomerDetailComponent } from './features/bill-customers/bill-customer-detail.component';
import { BillCustomerStatementPrintComponent } from './features/bill-customers/bill-customer-statement-print.component';
import { authGuard } from './core/guards/auth.guard';
import { guestGuard } from './core/guards/guest.guard';
import { superAdminGuard } from './core/guards/super-admin.guard';

export const appRoutes: Route[] = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'dashboard',
  },
  {
    path: 'login',
    component: LoginComponent,
    canActivate: [guestGuard],
  },
  {
    path: 'dashboard',
    component: DashboardPlaceholderComponent,
    canActivate: [authGuard],
  },
  {
    path: 'company',
    component: CompanyDetailsComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: 'products',
    component: ProductsComponent,
    canActivate: [authGuard],
  },
  {
    path: 'customers',
    component: CustomersComponent,
    canActivate: [authGuard],
  },
  {
    path: 'customers/:id/statement',
    component: CustomerStatementPrintComponent,
    canActivate: [authGuard],
  },
  {
    path: 'customers/:id',
    component: CustomerDetailComponent,
    canActivate: [authGuard],
  },
  {
    path: 'invoices',
    component: InvoiceListComponent,
    canActivate: [authGuard],
  },
  {
    path: 'invoices/new',
    component: InvoiceCreateComponent,
    canActivate: [authGuard],
  },
  {
    path: 'invoices/:id/edit',
    component: InvoiceCreateComponent,
    canActivate: [authGuard],
  },
  {
    path: 'invoices/:id/print',
    component: InvoicePrintComponent,
    canActivate: [authGuard],
  },
  {
    path: 'bill-invoices',
    component: BillInvoiceListComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: 'bill-invoices/create',
    component: BillInvoiceCreateComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: 'bill-invoices/:id/edit',
    component: BillInvoiceCreateComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: 'bill-invoices/:id/print',
    component: BillInvoicePrintComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: 'bill-customers',
    component: BillCustomersComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: 'bill-customers/:id/statement',
    component: BillCustomerStatementPrintComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: 'bill-customers/:id',
    component: BillCustomerDetailComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: 'users',
    component: UserManagementComponent,
    canActivate: [authGuard, superAdminGuard],
  },
  {
    path: '**',
    redirectTo: 'dashboard',
  },
];
